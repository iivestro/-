# Rebuild the exact upstream release with the fixed crypto dependency.
FROM golang:1.27.4-alpine AS patched-builder
RUN apk add --no-cache git g++ fuse
WORKDIR /source
RUN git clone --branch 4.56 --depth 1 https://github.com/seaweedfs/seaweedfs.git . \
    && test "$(git rev-parse HEAD)" = "604d3910123912cf3e0e4208b0bd38f117373fa7"
ENV GOTOOLCHAIN=local
RUN go get golang.org/x/crypto@v0.58.1-0.20261009181718-2f1f834330b2 \
    && go mod verify \
    && CGO_ENABLED=0 go build -ldflags "-extldflags -static -X github.com/seaweedfs/seaweedfs/weed/util/version.COMMIT=$(git rev-parse --short HEAD)" -o /out/weed ./weed \
    && go version -m /out/weed | grep -F 'golang.org/x/crypto' | grep -F 'v0.58.1-0.20261009181718-2f1f834330b2'
FROM chrislusf/seaweedfs:4.56 AS patched-runtime
RUN apk upgrade --no-cache
COPY --from=patched-builder /out/weed /usr/bin/weed
RUN weed version
# Distribute only the patched filesystem, not the superseded Go executable
# in the original image layers. Keep the upstream non-root switching entrypoint.
FROM scratch
COPY --from=patched-runtime / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
LABEL org.opencontainers.image.source="https://github.com/seaweedfs/seaweedfs" \
      org.opencontainers.image.version="4.56-hader-patched" \
      org.opencontainers.image.revision="604d3910123912cf3e0e4208b0bd38f117373fa7"
RUN test -x /entrypoint.sh && weed version
RUN chown seaweed:seaweed /data /etc/seaweedfs
USER seaweed
VOLUME ["/data"]
WORKDIR /data
EXPOSE 18080 18888 19333 7333 8080 8333 8888 9333
ENTRYPOINT ["/entrypoint.sh"]
CMD ["mini", "-dir=/data"]
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["weed", "version"]
