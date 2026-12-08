"""Container defaults for the independent HADER API."""

import os
import tempfile


bind = "0.0.0.0:8000"
timeout = 45
_worker_temp = tempfile.TemporaryDirectory(prefix="hader-worker-")
worker_tmp_dir = _worker_temp.name


def positive_setting(name, default):
    try:
        value = int(os.environ.get(name, default))
    except ValueError as error:
        raise ValueError(f"{name} must be a positive integer") from error
    if value < 1:
        raise ValueError(f"{name} must be a positive integer")
    return value


workers = positive_setting("HADER_WEB_WORKERS", 2)
threads = positive_setting("HADER_WEB_THREADS", 4)
