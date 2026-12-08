"""Local healthcheck for the independent container."""

from contextlib import closing
from http.client import HTTPConnection, HTTPException
import os


def main():
    host = os.environ.get("HADER_ALLOWED_HOSTS", "localhost").split(",", 1)[0].strip()
    try:
        with closing(HTTPConnection("127.0.0.1", 8000, timeout=6)) as connection:
            connection.request(
                "GET", "/ready", headers={"Host": host, "X-Forwarded-Proto": "https"}
            )
            return 0 if connection.getresponse().status == 200 else 1
    except (OSError, HTTPException):
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
