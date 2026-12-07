FROM nginx:stable-alpine
RUN apk upgrade --no-cache \
    && test "$(id -g nginx)" = 101 \
    && sed -i '/^[[:space:]]*user[[:space:]]/d; s@pid[[:space:]]\+/var/run/nginx.pid;@pid /tmp/nginx.pid;@' /etc/nginx/nginx.conf \
    && chown -R nginx:nginx /etc/nginx/conf.d /var/cache/nginx
USER nginx
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["nginx", "-t"]
