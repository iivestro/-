import time
from django.core.management.base import BaseCommand
from django.db import close_old_connections
from native.push import fanout_one_batch, process_one


class Command(BaseCommand):
    help = "Deliver due Web Push and Expo jobs; pass --watch for a long-running worker."

    def add_arguments(self, parser):
        parser.add_argument("--watch", action="store_true")

    def handle(self, *, watch, **options):
        while True:
            close_old_connections()
            expanded = fanout_one_batch()
            if process_one() or expanded:
                continue
            if not watch:
                return
            time.sleep(3)
