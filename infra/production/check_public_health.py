"""Probe the independent service over HTTPS without credentials or redirects."""

import json
import os
import ssl
import time
from contextlib import closing
from http.client import HTTPSConnection, HTTPException
from urllib.parse import urlsplit


ENDPOINTS = (
    ("/health", {"service": "hader-native", "status": "ok"}),
    ("/ready", {"status": "ready"}),
)


def secure_headers(response):
    hsts = (response.getheader("Strict-Transport-Security") or "").lower()
    max_ages = [part.strip().partition("=")[2].strip() for part in hsts.split(";")
                if part.strip().partition("=")[0] == "max-age"]
    csp = response.getheader("Content-Security-Policy") or ""
    directives = {part.strip() for part in csp.split(";")}
    return (
        len(max_ages) == 1 and max_ages[0].isdigit() and int(max_ages[0]) >= 31536000
        and response.getheader("X-Content-Type-Options") == "nosniff"
        and response.getheader("X-Frame-Options") == "DENY"
        and response.getheader("Referrer-Policy") in ("no-referrer", "same-origin", "strict-origin-when-cross-origin")
        and {"default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"} <= directives
    )


def check(origin):
    host = urlsplit(origin)
    if (host.scheme != "https" or not host.hostname or host.username is not None
            or host.path not in ("", "/") or host.query or host.fragment):
        raise ValueError("Set the monitor origin to the public HTTPS origin.")
    success = True
    for path, expected in ENDPOINTS:
        start = time.monotonic()
        status = 0
        passed = False
        try:
            tls_context = ssl.create_default_context(
                purpose=ssl.Purpose.SERVER_AUTH
            )
            tls_context.verify_mode = ssl.CERT_REQUIRED
            tls_context.check_hostname = True
            tls_context.minimum_version = ssl.TLSVersion.TLSv1_2

            with closing(HTTPSConnection(
                host.hostname,
                port=host.port,
                timeout=8,
                context=tls_context,
            )) as conn:
                conn.request("GET", path, headers={"Accept": "application/json"})
                response = conn.getresponse()
                status = response.status
                if status == 200:
                    data = json.loads(response.read(4096))
                    passed = (isinstance(data, dict) and all(data.get(key) == value for key, value in expected.items())
                              and secure_headers(response))
        except (HTTPException, OSError, ValueError):
            pass
        elapsed_ms = round((time.monotonic() - start) * 1000)
        print(f"| `{path}` | {status or '—'} | {elapsed_ms} | {'PASS' if passed else 'FAIL'} |")
        success &= passed
    return success


def main():
    print("| Endpoint | HTTP | ms | Result |")
    print("| --- | ---: | ---: | --- |")
    try:
        return 0 if check(os.environ.get("HADER_PUBLIC_MONITOR_ORIGIN", "")) else 1
    except ValueError as error:
        print(error)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
