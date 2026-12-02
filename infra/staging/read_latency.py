"""Authenticated HTTPS latency on the loopback-only disposable Compose deployment."""
import argparse
import concurrent.futures
import http.cookiejar
import json
import math
import ssl
import statistics
import time
import urllib.request

ORIGIN = "https://localhost:18443"
ROUTES = ("catalog/doctors", "bookings", "medical/history", "notifications", "queue")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ca", required=True)
    args = parser.parse_args()
    context = ssl.create_default_context(cafile=args.ca)
    jar = http.cookiejar.CookieJar()
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}),
        urllib.request.HTTPSHandler(context=context), urllib.request.HTTPCookieProcessor(jar))
    with client.open(ORIGIN + "/v2/session", timeout=10) as response:
        csrf = json.load(response)["csrfToken"]
    login = urllib.request.Request(ORIGIN + "/v2/session",
        data=json.dumps({"identifier": "07700000002", "password": "staging-fixture-A21"}).encode(),
        headers={"X-CSRFToken": csrf, "Origin": ORIGIN, "Content-Type": "application/json"})
    with client.open(login, timeout=10) as response:
        if json.load(response)["role"] != "patient":
            raise RuntimeError("Synthetic session failed")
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
            p95 = times[math.ceil(.95 * len(times)) - 1]
            print(f"LATENCY clients={concurrency} route={route} n={len(times)} "
                  f"median_ms={statistics.median(times):.1f} p95_ms={p95:.1f}", flush=True)
            passed = passed and p95 < 1000
    if not passed:
        raise SystemExit("HTTPS read p95 exceeded the one-second staging target")


if __name__ == "__main__":
    main()
