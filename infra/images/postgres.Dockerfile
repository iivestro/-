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
COPY prepare-runtime-config.sh /tmp/prepare-runtime-config.sh
RUN sh /tmp/prepare-runtime-config.sh postgres
# Repack only the runtime program directories and reviewed configuration.
# Exclude the build-stage home directories, temporary files and data volumes.
# Keep the patched privilege helper without distributing the obsolete binary.
FROM scratch
COPY --from=patched-runtime /bin/ /bin/
COPY --from=patched-runtime /sbin/ /sbin/
COPY --from=patched-runtime /lib/ /lib/
COPY --from=patched-runtime /usr/ /usr/
COPY --from=patched-runtime /runtime-config/ /etc/
COPY --from=patched-runtime /runtime-state/ /var/lib/
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=en_US.utf8 PG_MAJOR=16 PG_VERSION=16.16 PGDATA=/var/lib/postgresql/data
RUN test -x /usr/local/bin/docker-entrypoint.sh \
    && postgres --version | grep -F '16.16' \
    && cmp /sbin/su-exec /usr/local/bin/gosu \
    && gosu postgres id -u | grep -qx "$(id -u postgres)"
RUN mkdir -p "$PGDATA" /run/postgresql /var/run/postgresql /docker-entrypoint-initdb.d /tmp /var/tmp /var/log \
    && chown postgres:postgres /var/lib/postgresql "$PGDATA" /run/postgresql /var/run/postgresql \
    && chmod 0700 "$PGDATA" && chmod 0775 /run/postgresql /var/run/postgresql \
    && chown postgres:postgres /tmp /var/tmp \
    && chmod 0700 /tmp /var/tmp \
    && test ! -e /etc/shadow && test ! -e /etc/ssl/private
ENV HOME=/var/lib/postgresql
USER postgres
RUN initdb -D /tmp/hader-build-check --auth-local=peer --auth-host=reject \
    && rm -rf /tmp/hader-build-check
VOLUME ["/var/lib/postgresql/data"]
ENTRYPOINT ["docker-entrypoint.sh"]
STOPSIGNAL SIGINT
EXPOSE 5432
CMD ["postgres"]
HEALTHCHECK --interval=5s --timeout=3s --retries=15 CMD ["pg_isready"]
