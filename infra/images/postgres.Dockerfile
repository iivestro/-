FROM postgres:16-alpine
# Preserve the official entrypoint and replace its outdated Go privilege-drop helper
# with Alpine's maintained su-exec. Both execute the requested command as the named user.
RUN apk upgrade --no-cache && apk add --no-cache su-exec \
    && test -x /usr/local/bin/gosu \
    && rm -f /usr/local/bin/gosu /usr/local/bin/su-exec \
    && install -m 0755 /sbin/su-exec /usr/local/bin/gosu \
    && test ! -L /usr/local/bin/gosu \
    && cmp /sbin/su-exec /usr/local/bin/gosu \
    && gosu postgres id -u | grep -qx "$(id -u postgres)"
HEALTHCHECK --interval=5s --timeout=3s --retries=15 CMD ["pg_isready"]
