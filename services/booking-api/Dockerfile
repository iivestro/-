FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes --only-binary=:all: --no-deps -r requirements.txt && pip check && useradd --uid 10001 --create-home hader
COPY manage.py .
COPY booking ./booking
USER hader
EXPOSE 8000
CMD ["gunicorn", "booking.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2", "--threads", "4", "--timeout", "40"]
