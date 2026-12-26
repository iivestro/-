from unittest import TextTestResult

from django.conf import settings
from django.test.runner import DiscoverRunner
from redis import Redis


TEST_REDIS = "redis://hader-aura-test-redis:6379/13"


class IsolatedRedisRunner(DiscoverRunner):
    def get_resultclass(self):
        if settings.HADER_LIMIT_REDIS_URL != TEST_REDIS:
            raise RuntimeError("Unsafe test Redis configuration")

        class Result(TextTestResult):
            def startTest(self, test):
                with Redis.from_url(
                    TEST_REDIS,
                    socket_connect_timeout=2,
                    socket_timeout=2,
                ) as client:
                    for pattern in ("hader:login:*", "hader:rate:*"):
                        for key in client.scan_iter(match=pattern):
                            client.delete(key)

                super().startTest(test)

        return Result
