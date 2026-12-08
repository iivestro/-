"""Authenticated HTTPS latency on the loopback-only disposable Compose deployment."""

import argparse
import concurrent.futures
import http.cookiejar
import json
import math
from pathlib import Path
import sys
import ssl
import statistics
from urllib.error import URLError
import time
import urllib.request
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/booking-api"))
from native.test_documents_fixture import sample_pdf

ORIGIN = "https://localhost:18443"
ROUTES = ("catalog/doctors", "bookings", "medical/history", "notifications", "queue")


def load_fixture_session(path):
    # curl writes Netscape session cookies with expiry 0; urllib expects None.
    # urllib also represents host-only localhost cookies as localhost.local.
    source = http.cookiejar.MozillaCookieJar(str(path))
    source.load(ignore_discard=True, ignore_expires=True)
    jar = http.cookiejar.CookieJar()
    for cookie in source:
        if cookie.domain != "localhost" or cookie.domain_specified or not cookie.secure:
            continue
        if cookie.expires == 0:
            cookie.expires = None
            cookie.discard = True
        if cookie.is_expired():
            continue
        cookie.domain = "localhost.local"
        jar.set_cookie(cookie)
    return jar


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ca", required=True)
    parser.add_argument(
        "--fixture-session",
        required=True,
        type=Path,
        help="Cookie jar from the disposable smoke test",
    )
    args = parser.parse_args()
    context = ssl.create_default_context(cafile=args.ca)
    jar = load_fixture_session(args.fixture_session)
    client = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPSHandler(context=context),
        urllib.request.HTTPCookieProcessor(jar),
    )

    # All browser suites use this runner's loopback IP. Respect the existing
    # throttle while checking the existing fixture; never retry timed reads.
    def setup_request(request):
        for attempt in range(3):
            try:
                return client.open(request, timeout=10)
            except HTTPError as error:
                if error.code != 429 or attempt == 2:
                    raise
                wait = int(error.headers.get("Retry-After", "61"))
                error.close()
                time.sleep(min(61, max(1, wait)))
        raise RuntimeError("Synthetic session check retry budget exhausted")

    # The smoke test has already exercised registration and authenticated login.
    # Verify the existing disposable identity before timing any reads or writes.
    with setup_request(ORIGIN + "/v2/session") as response:
        session = json.load(response)
        if (
            session["role"] != "patient"
            or (session.get("account") or {}).get("full_name") != "Synthetic Patient"
        ):
            raise RuntimeError("Expected authenticated disposable smoke-test patient")
    # Share only the immutable cookie header across read-only workers.
    headers = {}
    cookie_request = urllib.request.Request(ORIGIN + "/v2/bookings")
    jar.add_cookie_header(cookie_request)
    headers["Cookie"] = cookie_request.get_header("Cookie")

    def measure(route):
        request = urllib.request.Request(ORIGIN + "/v2/" + route, headers=headers)
        start = time.perf_counter()
        with urllib.request.urlopen(request, context=context, timeout=10) as response:
            json.load(response)
        return route, (time.perf_counter() - start) * 1000

    passed = True
    for concurrency in (1, 4, 8):
        with concurrent.futures.ThreadPoolExecutor(concurrency) as pool:
            samples = list(pool.map(measure, ROUTES * 10))
        for route in ROUTES:
            times = sorted(ms for name, ms in samples if name == route)
            p95 = times[math.ceil(0.95 * len(times)) - 1]
            print(
                f"LATENCY clients={concurrency} route={route} n={len(times)} "
                f"median_ms={statistics.median(times):.1f} p95_ms={p95:.1f}",
                flush=True,
            )
            passed = passed and p95 < 1000
    # The read and write phases together stay inside the normal per-user rate limit.
    # Use only the synthetic patient and the loopback TLS endpoint above.
    mutation_headers = {**headers, "X-CSRFToken": session["csrfToken"], "Origin": ORIGIN}
    pdf = sample_pdf(padding=65536)
    multipart = (
        b'--hader-boundary\r\nContent-Disposition: form-data; name="title"\r\n\r\nLoad fixture\r\n'
        b'--hader-boundary\r\nContent-Disposition: form-data; name="file"; filename="fixture.pdf"\r\n'
        b"Content-Type: application/pdf\r\n\r\n" + pdf + b"\r\n--hader-boundary--\r\n"
    )
    history = json.dumps(
        {"chronic_conditions": "synthetic", "current_complaints": "synthetic"}
    ).encode()

    def write(kind):
        if kind == "upload":
            path, method, body, mime = (
                "medical/records",
                "POST",
                multipart,
                "multipart/form-data; boundary=hader-boundary",
            )
        else:
            path, method, body, mime = "medical/history", "PUT", history, "application/json"
        request = urllib.request.Request(
            ORIGIN + "/v2/" + path,
            method=method,
            data=body,
            headers={**mutation_headers, "Content-Type": mime},
        )
        start = time.perf_counter()
        try:
            with urllib.request.urlopen(request, context=context, timeout=10) as response:
                value = json.load(response)
                ok = (
                    (response.status == 201 and value.get("file_size") == len(pdf))
                    if kind == "upload"
                    else (
                        response.status == 200
                        and value["data"]["current_complaints"] == "synthetic"
                    )
                )
        except (URLError, OSError, ValueError, KeyError):
            ok = False
        return kind, (time.perf_counter() - start) * 1000, ok

    for workers in (1, 8, 16):
        start = time.perf_counter()
        with concurrent.futures.ThreadPoolExecutor(workers) as pool:
            observations = list(pool.map(write, ("history", "upload") * 12))
        elapsed = time.perf_counter() - start
        print(f"MIXED session_users=1 workers={workers} attempts=24 rps={24 / elapsed:.1f}")
        for kind in ("history", "upload"):
            results = [(ms, ok) for op, ms, ok in observations if op == kind]
            times = sorted(ms for ms, ok in results)
            errors = sum(not ok for ms, ok in results)
            p95, p99 = (times[math.ceil(q * len(times)) - 1] for q in (0.95, 0.99))
            print(
                f"WRITE op={kind} n={len(results)} errors={errors} p50_ms={statistics.median(times):.1f} "
                f"p95_ms={p95:.1f} p99_ms={p99:.1f}",
                flush=True,
            )
            passed = passed and errors == 0 and p95 < 1000
    if not passed:
        raise SystemExit("Staging latency or response correctness target failed")


if __name__ == "__main__":
    main()
