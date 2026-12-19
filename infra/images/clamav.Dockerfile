FROM clamav/clamav:1.4.7
# Patch Alpine libraries and prepare the signature store before dropping privileges.
RUN apk upgrade --no-cache \
    && test -x /init-unprivileged \
    && chown -R clamav:clamav /var/lib/clamav
USER clamav
ENTRYPOINT ["/init-unprivileged"]
HEALTHCHECK --start-period=6m --interval=30s --timeout=10s --retries=3 CMD ["/usr/local/bin/clamdcheck.sh"]
