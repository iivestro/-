"""Measure primary-to-standby WAL lag without routing application reads."""
import os

from django.core.management.base import BaseCommand, CommandError
from django.db import connection
import psycopg


class Command(BaseCommand):
    help = "Verify WAL readiness, and optionally measure a TLS standby using HADER_STANDBY_DSN."

    def handle(self, **options):
        with connection.cursor() as cursor:
            cursor.execute("""
                SELECT pg_is_in_recovery(), current_setting('wal_level'),
                       current_setting('max_wal_senders')::int,
                       CASE WHEN NOT pg_is_in_recovery() THEN pg_current_wal_lsn()::text END
            """)
            in_recovery, wal_level, senders, primary_lsn = cursor.fetchone()
        if in_recovery or wal_level not in {"replica", "logical"} or senders < 1:
            raise CommandError("Primary WAL settings are unsuitable for a physical standby.")
        dsn = os.environ.get("HADER_STANDBY_DSN")
        if not dsn:
            self.stdout.write("Primary WAL settings support physical replication.")
            return
        try:
            with psycopg.connect(dsn, sslmode="verify-full", connect_timeout=3,
                                 options="-c default_transaction_read_only=on -c statement_timeout=3000") as standby:
                in_recovery, streaming, lag = standby.execute("""
                    SELECT pg_is_in_recovery(), EXISTS(SELECT FROM pg_stat_wal_receiver),
                           GREATEST(0, pg_wal_lsn_diff(%s::pg_lsn, pg_last_wal_replay_lsn()))::bigint
                    WHERE pg_last_wal_replay_lsn() IS NOT NULL
                """, (primary_lsn,)).fetchone() or (False, False, None)
        except (psycopg.Error, ValueError):
            raise CommandError("Standby connection or WAL query failed.") from None
        if not in_recovery or not streaming or lag is None:
            raise CommandError("Standby WAL receiver is inactive or has not replayed WAL.")
        self.stdout.write(f"Standby is streaming. WAL bytes behind sampled primary: {lag}.")
