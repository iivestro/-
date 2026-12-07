FROM redis:7-alpine
RUN apk upgrade --no-cache
HEALTHCHECK --interval=5s --timeout=3s --retries=15 CMD ["redis-cli", "ping"]
