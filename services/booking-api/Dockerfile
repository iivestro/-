FROM python:3.12-slim
# Install available distribution security fixes and update the Python installer.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* \
    && python -m pip install --no-cache-dir --only-binary :all: --upgrade pip==26.2.2
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes --only-binary=:all: --no-deps -r requirements.txt && pip check && useradd --uid 10001 --create-home hader
COPY manage.py .
COPY booking ./booking
USER hader
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["python", "-c", "import urllib.request; assert urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3).status == 200"]
CMD ["gunicorn", "booking.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2", "--threads", "4", "--timeout", "40"]
