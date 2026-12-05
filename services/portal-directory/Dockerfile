FROM python:3.12-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY build.py rank.cpp catalog.json ./
RUN python build.py

FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir --only-binary=:all: gunicorn==23.0.0
COPY --from=build /app/rank.so /app/directory.sqlite ./
COPY service.py .
USER 65534:65534
EXPOSE 8000
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "service:application"]
