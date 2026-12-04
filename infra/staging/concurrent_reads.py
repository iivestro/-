"""Measure bounded, authenticated reads on the disposable loopback-only deployment."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPException, HTTPSConnection
import json
import math
import re
import ssl
from time import perf_counter


ROUTES = ("catalog/doctors", "bookings", "medical/history", "notifications", "queue")
SESSION = re.compile(r"[a-z0-9]{32}")


def read_sample(connection, route, session):
    start = perf_counter()
    try:
        connection.request("GET", f"/v2/{route}", headers={"Cookie": f"hader_native_session={session}"})
        response = connection.getresponse()
        body = response.read()
        result = f"http:{response.status}"
        if response.status == 200:
            value = json.loads(body)
            if not isinstance(value, dict):
                result = "payload:shape"
    except (OSError, HTTPException) as exc:
        connection.close()
        result = f"transport:{type(exc).__name__}"
    except (ValueError, UnicodeError):
        result = "payload:json"
    return route, result, (perf_counter() - start) * 1000


def read_client(context, port, session, cycles, offset):
    routes = ROUTES[offset:] + ROUTES[:offset]
    with closing(HTTPSConnection("localhost", port, timeout=8, context=context)) as connection:
        return [read_sample(connection, route, session) for route in routes * cycles]


def summary(samples, elapsed, workers):
    results = Counter(status for _, status, _ in samples)
    timings = sorted(ms for _, status, ms in samples if status == "http:200")
    failures = Counter((route, status) for route, status, _ in samples if status != "http:200")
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
        **{f"p{int(percent * 100)}_ms": round(timings[math.ceil(percent * len(timings)) - 1], 1)
           if timings else None for percent in (.5, .95, .99)},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ca", required=True)
    parser.add_argument("--sessions", type=argparse.FileType(), required=True)
    parser.add_argument("--port", type=int, choices=(18443, 18449), default=18443)
    parser.add_argument("--clients", type=int, nargs="+", default=[8, 16, 32, 64])
    parser.add_argument("--cycles", type=int, choices=range(1, 7), default=3)
    args = parser.parse_args()
    if args.clients != sorted(set(args.clients)) or not 1 <= min(args.clients) <= max(args.clients) <= 512:
        parser.error("Client counts must be unique, increasing, and between 1 and 512.")
    if sum(args.clients) > 1024:
        parser.error("At most 1024 distinct synthetic sessions per run are supported.")
    with args.sessions as file:
        sessions = file.read().splitlines()
    if len(sessions) != sum(args.clients) or len(set(sessions)) != len(sessions):
        parser.error("Supply one distinct staging session per client, with no reuse between phases.")
    if not all(SESSION.fullmatch(value) for value in sessions):
        parser.error("Invalid staging session file.")

    context = ssl.create_default_context(cafile=args.ca)
    with closing(HTTPSConnection("localhost", args.port, timeout=8, context=context)) as connection:
        connection.request("GET", "/health")
        response = connection.getresponse()
        if response.status != 200 or json.loads(response.read()).get("service") != "hader-native":
            parser.exit(1, "Independent staging is not ready.\n")

    offset = 0
    passed = True
    for workers in args.clients:
        start = perf_counter()
        with ThreadPoolExecutor(max_workers=workers) as pool:
            batch = [pool.submit(read_client, context, args.port, session, args.cycles, idx % len(ROUTES))
                     for idx, session in enumerate(sessions[offset:offset + workers])]
            samples = [sample for job in batch for sample in job.result()]
        result = summary(samples, perf_counter() - start, workers)
        print(json.dumps(result), flush=True)
        passed = passed and result["error_rate"] == 0 and result["p95_ms"] is not None and result["p95_ms"] < 1000
        offset += workers
    if not passed:
        parser.exit(1, "Concurrent staging read budget exceeded.\n")


if __name__ == "__main__":
    main()
