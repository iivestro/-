FROM nginx:stable-alpine
RUN apk upgrade --no-cache \
    && test "$(id -g nginx)" = 101 \
    && sed -i '/^[[:space:]]*user[[:space:]]/d; s@^[[:space:]]*pid[[:space:]][[:space:]]*[^;]*;@pid /tmp/nginx.pid;@' /etc/nginx/nginx.conf \
    && sed -i '/^worker_processes/a worker_rlimit_nofile 65536;' /etc/nginx/nginx.conf \
    && sed -i 's/worker_connections[[:space:]]*[0-9]*;/worker_connections 32768;/' /etc/nginx/nginx.conf \
    && grep -Fx 'pid /tmp/nginx.pid;' /etc/nginx/nginx.conf \
    && install -d -m 0750 -o nginx -g nginx /var/cache/nginx \
    && chown -R nginx:nginx /etc/nginx/conf.d /var/cache/nginx
USER nginx
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["nginx", "-t"]
