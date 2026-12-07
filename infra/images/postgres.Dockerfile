FROM postgres:16.16-alpine AS patched-runtime
# Preserve the official entrypoint and replace its outdated Go privilege-drop helper
# with Alpine's maintained su-exec. Both execute the requested command as the named user.
RUN apk upgrade --no-cache && apk add --no-cache su-exec \
    && test -x /usr/local/bin/gosu \
    && rm -f /usr/local/bin/gosu /usr/local/bin/su-exec \
    && install -m 0755 /sbin/su-exec /usr/local/bin/gosu \
    && test ! -L /usr/local/bin/gosu \
    && cmp /sbin/su-exec /usr/local/bin/gosu \
    && gosu postgres id -u | grep -qx "$(id -u postgres)"
# Repack the patched root filesystem so no superseded executable remains
# in the distributable image's lower layers. Retain the official entrypoint,
# data volume, user-switching behavior and PostgreSQL shutdown semantics.
FROM scratch
COPY --from=patched-runtime / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=en_US.utf8 PG_MAJOR=16 PG_VERSION=16.16 PGDATA=/var/lib/postgresql/data
RUN test -x /usr/local/bin/docker-entrypoint.sh \
    && postgres --version | grep -F '16.16' \
    && cmp /sbin/su-exec /usr/local/bin/gosu \
    && gosu postgres id -u | grep -qx "$(id -u postgres)"
RUN mkdir -p "$PGDATA" /var/run/postgresql && chown postgres:postgres "$PGDATA" /var/run/postgresql && chmod 0700 "$PGDATA" && chmod 0775 /var/run/postgresql
USER postgres
VOLUME ["/var/lib/postgresql/data"]
ENTRYPOINT ["docker-entrypoint.sh"]
STOPSIGNAL SIGINT
EXPOSE 5432
CMD ["postgres"]
HEALTHCHECK --interval=5s --timeout=3s --retries=15 CMD ["pg_isready"]
