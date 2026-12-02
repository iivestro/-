#!/bin/sh
set -eu
[ "${HADER_HOSTED_DEMO:-}" = "1" ] && [ "${RENDER:-}" = "true" ]
export DJANGO_SETTINGS_MODULE=native.render_demo_settings
python manage.py migrate --noinput
python manage.py shell < native/seed_render_demo.py
exec gunicorn booking.wsgi:application --bind "0.0.0.0:${PORT:-10000}" --workers 1 --threads 4 --timeout 45 --worker-tmp-dir /tmp
