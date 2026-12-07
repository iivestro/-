FROM chrislusf/seaweedfs:4.56
RUN apk upgrade --no-cache
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["weed", "version"]
