import time
from django.core.management.base import BaseCommand
from native.push import process_one


class Command(BaseCommand):
    help = "Deliver due Web Push and Expo jobs; pass --watch for a long-running worker."

    def add_arguments(self, parser):
        parser.add_argument("--watch", action="store_true")

    def handle(self, *, watch, **options):
        while True:
            if process_one():
                continue
            if not watch:
                return
            time.sleep(3)
