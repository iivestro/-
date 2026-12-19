FROM clamav/clamav:1.4.7
# Retain upstream signatures and entrypoint while applying Alpine security fixes.
RUN apk upgrade --no-cache
