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
FROM chrislusf/seaweedfs:4.56
RUN apk upgrade --no-cache
COPY --from=patched-builder /out/weed /usr/bin/weed
RUN weed version
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["weed", "version"]
