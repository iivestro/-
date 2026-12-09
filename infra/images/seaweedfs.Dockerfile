# Rebuild the exact upstream release with the fixed crypto dependency.
FROM golang:1.27.5-alpine AS patched-builder
RUN apk add --no-cache git g++ fuse
WORKDIR /source
RUN git clone --branch 4.56 --depth 1 https://github.com/seaweedfs/seaweedfs.git . \
    && test "$(git rev-parse HEAD)" = "604d3910123912cf3e0e4208b0bd38f117373fa7"
ENV GOTOOLCHAIN=local GOSUMDB=sum.golang.org
# Apply an exact reviewed lock-file patch to the pinned upstream commit.
# The checksum entries come from upstream SeaweedFS commit b9ece78775b929b0a47b82325c01d8204cdcc44c.
COPY seaweedfs-dependencies.patch /tmp/seaweedfs-dependencies.patch
RUN git apply --check /tmp/seaweedfs-dependencies.patch \
    && git apply /tmp/seaweedfs-dependencies.patch \
    && go get golang.org/x/net@v0.64.0 \
    && go mod verify \
    && sha256sum go.mod go.sum > /tmp/seaweedfs-lock.sha256 \
    && CGO_ENABLED=0 go build -mod=readonly -ldflags "-extldflags -static -X github.com/seaweedfs/seaweedfs/weed/util/version.COMMIT=$(git rev-parse --short HEAD)" -o /out/weed ./weed \
    && go mod verify \
    && sha256sum -c /tmp/seaweedfs-lock.sha256 \
    && go version -m /out/weed | grep -F 'go1.27.5' \
    && go version -m /out/weed | grep -F 'golang.org/x/net' | grep -F 'v0.64.0' \
    && go version -m /out/weed | grep -F 'golang.org/x/crypto' | grep -F 'v0.59.0' \
    && go version -m /out/weed | grep -F 'golang.org/x/text' | grep -F 'v0.44.0'
FROM chrislusf/seaweedfs:4.56 AS patched-runtime
RUN apk upgrade --no-cache
COPY --from=patched-builder /out/weed /usr/bin/weed
RUN weed version
COPY prepare-runtime-config.sh /tmp/prepare-runtime-config.sh
RUN sh /tmp/prepare-runtime-config.sh seaweedfs
# Distribute the selected runtime directories and patched executable only.
# Do not include the builder's home, source checkout, caches or data volumes.
FROM scratch
COPY --from=patched-runtime /bin/ /bin/
COPY --from=patched-runtime /sbin/ /sbin/
COPY --from=patched-runtime /lib/ /lib/
COPY --from=patched-runtime /usr/ /usr/
COPY --from=patched-runtime /runtime-config/ /etc/
COPY --from=patched-runtime /runtime-state/ /var/lib/
COPY --from=patched-runtime /entrypoint.sh /entrypoint.sh
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
LABEL org.opencontainers.image.source="https://github.com/seaweedfs/seaweedfs" \
      org.opencontainers.image.version="4.56-hader-patched" \
      org.opencontainers.image.revision="604d3910123912cf3e0e4208b0bd38f117373fa7"
RUN test -x /entrypoint.sh && weed version
RUN mkdir -p /data /tmp /var/tmp /var/run /var/log \
    && chown seaweed:seaweed /data /etc/seaweedfs \
    && chown seaweed:seaweed /tmp /var/tmp \
    && chmod 0700 /tmp /var/tmp \
    && test ! -e /etc/shadow && test ! -e /etc/ssl/private
ENV HOME=/data
USER seaweed
VOLUME ["/data"]
WORKDIR /data
EXPOSE 18080 18888 19333 7333 8080 8333 8888 9333
ENTRYPOINT ["/entrypoint.sh"]
CMD ["mini", "-dir=/data"]
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["weed", "version"]
