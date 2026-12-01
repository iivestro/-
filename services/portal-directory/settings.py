import os

SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DEBUG = False
ROOT_URLCONF = "service"
ALLOWED_HOSTS = os.environ.get("HADER_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware", "django.middleware.common.CommonMiddleware"]
INSTALLED_APPS = []
