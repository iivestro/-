FROM python:3.12-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY build.py rank.cpp catalog.json ./
RUN python build.py

FROM python:3.12-slim
# Install available distribution security fixes and update the Python installer.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* \
    && python -m pip install --no-cache-dir --only-binary :all: --upgrade pip==26.2.2
WORKDIR /app
RUN pip install --no-cache-dir --only-binary=:all: gunicorn==23.0.0
COPY --from=build /app/rank.so /app/directory.sqlite ./
COPY service.py .
USER 65534:65534
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["python", "-c", "import urllib.request; assert urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3).status == 200"]
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "service:application"]
