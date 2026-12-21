"""Measure authenticated reads and opt-in clinical writes on disposable loopback staging."""
import argparse
import asyncio
from base64 import b64decode
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPException, HTTPSConnection
import json
import math
import re
import ssl
from time import perf_counter
from uuid import UUID


ROUTES = ("session", "catalog/doctors", "bookings", "medical/history", "notifications", "queue")
SESSION = re.compile(r"[a-z0-9]{32}")
CSRF = re.compile(r"[A-Za-z0-9]{32}")
PNG = b64decode("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==")
BOUNDARY = "hader-load-record-boundary"
ATTACHMENT = (
    f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="title"\r\n\r\nSynthetic report\r\n'
    f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="fixture.png"\r\n'
    'Content-Type: image/png\r\n\r\n'
).encode() + PNG + f"\r\n--{BOUNDARY}--\r\n".encode()



def request_sample(connection, method, route, headers, expected, body=None, verify=None):
    start = perf_counter()
    label = route if method == "GET" and verify is None else f"{method} {route}"
    value = None
    try:
        connection.request(method, f"/v2/{route}", body=body, headers=headers)
        response = connection.getresponse()
        payload = response.read()
        result = f"http:{response.status}"
        if response.status == expected:
            if verify is not None:
                if not verify(payload):
                    result = "payload:bytes"
            else:
                value = json.loads(payload)
                if not isinstance(value, dict):
                    result = "payload:shape"
    except (OSError, HTTPException) as exc:
        connection.close()
        result = f"transport:{type(exc).__name__}"
    except (ValueError, UnicodeError):
        result = "payload:json"
    return (label, result, (perf_counter() - start) * 1000, result == f"http:{expected}"), value


def staging_connection(context, port, timeout):
    """Only the two dedicated loopback staging listeners are supported."""
    if port == 18443:
        return HTTPSConnection("localhost", 18443, timeout=timeout, context=context)
    if port == 18449:
        return HTTPSConnection("localhost", 18449, timeout=timeout, context=context)
    raise ValueError("Unsupported staging port")


def read_client(context, port, session, cycles, offset):
    routes = ROUTES[offset:] + ROUTES[:offset]
    headers = {"Cookie": f"hader_native_session={session}"}
    with closing(staging_connection(context, port, 12)) as connection:
        return [request_sample(connection, "GET", route, headers, 200)[0] for route in routes * cycles]


def valid_nearby(payload):
    data = json.loads(payload)
    return isinstance(data, list) and bool(data) and all(
        isinstance(row, dict) and isinstance(row.get("distance_km"), (int, float))
        and isinstance(row.get("latitude"), (int, float)) and isinstance(row.get("longitude"), (int, float))
        and -90 <= row["latitude"] <= 90 and -180 <= row["longitude"] <= 180
        for row in data
    ) and all(a["distance_km"] <= b["distance_km"] for a, b in zip(data, data[1:]))


def mixed_client(context, port, fixture, cycles, offset):
    session, csrf, clinic, date = fixture
    headers = {"Cookie": f"hader_native_session={session}; csrftoken={csrf}",
               "X-CSRFToken": csrf, "Origin": f"https://localhost:{port}"}
    json_headers = {**headers, "Content-Type": "application/json"}
    with closing(staging_connection(context, port, 12)) as connection:
        routes = ROUTES[offset:] + ROUTES[:offset]
        samples = [request_sample(connection, "GET", route, headers, 200)[0] for route in routes * cycles]
        booking, _ = request_sample(connection, "POST", "bookings", json_headers, 201, json.dumps({
            "kind": "doctor", "doctor_id": clinic, "requested_date": date, "notes": "Synthetic load appointment",
        }))
        history, _ = request_sample(connection, "PUT", "medical/history", json_headers, 200, json.dumps({
            "chronic_conditions": "Synthetic fixture", "current_complaints": "",
        }))
        upload, record = request_sample(connection, "POST", "medical/records",
            {**headers, "Content-Type": f"multipart/form-data; boundary={BOUNDARY}"}, 201, ATTACHMENT)
        samples.extend((booking, history, upload))
        for kind in ("doctors", "centers"):
            sample, _ = request_sample(connection, "POST", f"providers/nearby?kind={kind}",
                                       json_headers, 200, json.dumps({"latitude": 32, "longitude": 44.3}),
                                       verify=valid_nearby)
            samples.append(sample)
        if upload[-1]:
            try:
                record_id = UUID(record["id"])
            except (KeyError, ValueError, TypeError):
                samples.append(("GET medical/records/{id}", "payload:record-id", 0, False))
            else:
                download, _ = request_sample(connection, "GET", f"medical/records/{record_id}", headers, 200,
                    verify=lambda payload: payload == PNG)
                samples.append(("GET medical/records/{id}", *download[1:]))
        return samples


async def scheduled_reads(context, port, sessions, cycles, seconds, connection_limit):
    """Use one coroutine per synthetic session and retain the normal rate limits."""
    import aiohttp

    connector = aiohttp.TCPConnector(limit=connection_limit, ssl=context)
    async with aiohttp.ClientSession(connector=connector, cookie_jar=aiohttp.DummyCookieJar(),
                                     timeout=aiohttp.ClientTimeout(total=25)) as client:
        async def read(index, cookie, cycle):
            await asyncio.sleep(seconds * index / len(sessions))
            route = ROUTES[(index + cycle) % len(ROUTES)]
            start = perf_counter()
            try:
                async with client.get(f"https://localhost:{port}/v2/{route}", allow_redirects=False,
                                      headers={"Cookie": f"hader_native_session={cookie}"}) as response:
                    raw = await response.read()
                    status = f"http:{response.status}"
                    if response.status == 200 and not isinstance(json.loads(raw), dict):
                        status = "payload:shape"
            except (aiohttp.ClientError, TimeoutError, OSError) as error:
                status = f"transport:{type(error).__name__}"
            except (ValueError, UnicodeError):
                status = "payload:json"
            return route, status, (perf_counter() - start) * 1000, status == "http:200"

        samples = []
        for cycle in range(cycles):
            samples.extend(await asyncio.gather(*(read(i, session, cycle) for i, session in enumerate(sessions))))
        return samples


def percentiles(timings):
    return {f"p{pct}_ms": round(timings[math.ceil(pct / 100 * len(timings)) - 1], 1) if timings else None
            for pct in (50, 95, 99)}


def summary(samples, elapsed, workers):
    results = Counter(status for _, status, _, _ in samples)
    timings = sorted(ms for _, _, ms, passed in samples if passed)
    failures = Counter((route, status) for route, status, _, passed in samples if not passed)
    routes = {}
    for route, _, ms, passed in samples:
        route_data = routes.setdefault(route, {"attempts": 0, "times": []})
        route_data["attempts"] += 1
        if passed:
            route_data["times"].append(ms)
    return {
        "clients": workers,
        "attempts": len(samples),
        "successes": len(timings),
        "requests_per_second": round(len(samples) / elapsed, 1),
        "error_rate": round((len(samples) - len(timings)) / len(samples), 5),
        "status_counts": dict(sorted(results.items())),
        "errors_by_route": [
            {"route": route, "kind": status, "count": count}
            for (route, status), count in sorted(failures.items())
        ],
        **percentiles(timings),
        "operations": {route: {"attempts": data["attempts"], "successes": len(data["times"]),
                               **percentiles(sorted(data["times"]))}
                       for route, data in sorted(routes.items())},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ca", required=True)
    parser.add_argument("--sessions", type=argparse.FileType(), required=True)
    parser.add_argument("--port", type=int, choices=(18443, 18449), default=18443)
    parser.add_argument("--clients", type=int, nargs="+", default=[8, 16, 32, 64])
    parser.add_argument("--cycles", type=int, choices=range(1, 7), default=3)
    parser.add_argument("--mixed", action="store_true", help="Use synthetic write sessions and upload a generated image.")
    parser.add_argument("--operation-p95-ms", type=int, default=1000,
                        help="Exclusive p95 limit applied independently to every operation (default: 1000).")
    parser.add_argument("--schedule-seconds", type=int,
                        help="Space one read per session over this many seconds per cycle. Zero starts them together.")
    parser.add_argument("--connection-limit", type=int, default=400,
                        help="Max open client connections in scheduled mode (default: 400).")
    args = parser.parse_args()
    if args.operation_p95_ms < 1:
        parser.error("The operation p95 limit must be positive.")
    scheduled = args.schedule_seconds is not None
    max_clients, max_total = (10000, 10000) if scheduled else (2048, 4096)
    if scheduled and (args.mixed or not 0 <= args.schedule_seconds <= 900
                      or not 1 <= args.connection_limit <= 10000):
        parser.error("Scheduled mode accepts reads, 0 to 900 seconds and 1 to 10000 open connections.")
    if args.clients != sorted(set(args.clients)) or not 1 <= min(args.clients) <= max(args.clients) <= max_clients:
        parser.error(f"Client counts must be unique, increasing, and between 1 and {max_clients}.")
    if sum(args.clients) > max_total:
        parser.error(f"At most {max_total} distinct synthetic sessions per run are supported.")
    with args.sessions as file:
        sessions = file.read().splitlines()
    if args.mixed:
        sessions = [line.split(" ") for line in sessions]
        if not all(len(row) == 4 and SESSION.fullmatch(row[0]) and CSRF.fullmatch(row[1])
                   and re.fullmatch(r"[0-9a-f-]{36}", row[2]) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", row[3])
                   for row in sessions):
            parser.error("Invalid mixed staging session file.")
    elif not all(SESSION.fullmatch(value) for value in sessions):
        parser.error("Invalid staging session file.")
    identities = [row[0] for row in sessions] if args.mixed else sessions
    if len(identities) != sum(args.clients) or len(set(identities)) != len(identities):
        parser.error("Supply one distinct staging session per client, with no reuse between phases.")
    context = ssl.create_default_context(cafile=args.ca)
    with closing(staging_connection(context, args.port, 8)) as connection:
        connection.request("GET", "/health")
        response = connection.getresponse()
        if response.status != 200 or json.loads(response.read()).get("service") != "hader-native":
            parser.exit(1, "Independent staging is not ready.\n")

    run_client = mixed_client if args.mixed else read_client
    offset = 0
    passed = True
    for workers in args.clients:
        start = perf_counter()
        selected = sessions[offset:offset + workers]
        if scheduled:
            samples = asyncio.run(scheduled_reads(context, args.port, selected, args.cycles,
                                                  args.schedule_seconds, args.connection_limit))
        else:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                batch = [pool.submit(run_client, context, args.port, session, args.cycles, idx % len(ROUTES))
                         for idx, session in enumerate(selected)]
                samples = [sample for job in batch for sample in job.result()]
        result = summary(samples, perf_counter() - start, workers)
        print(json.dumps(result), flush=True)
        slow_operations = [route for route, operation in result["operations"].items()
                           if operation["p95_ms"] is None or operation["p95_ms"] >= args.operation_p95_ms]
        if slow_operations:
            print(f"{workers} sessions exceeded the p95 budget: {', '.join(slow_operations)}", flush=True)
        passed = passed and result["attempts"] == result["successes"] and not slow_operations
        offset += workers
    if not passed:
        parser.exit(1, "Concurrent staging request budget exceeded.\n")


if __name__ == "__main__":
    main()
