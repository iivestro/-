FROM nginx:stable-alpine
RUN apk upgrade --no-cache
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["nginx", "-t"]
