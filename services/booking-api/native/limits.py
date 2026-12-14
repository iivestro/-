"""Bounded Redis sliding windows shared by all independent API replicas."""
from functools import lru_cache
from hashlib import sha256
from uuid import uuid4

from django.conf import settings
from django.utils.crypto import salted_hmac
from redis import Redis, RedisError
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

_WINDOW = """
local now = redis.call('TIME')
local ms = now[1] * 1000 + math.floor(now[2] / 1000)
local cutoff = ms - tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then
    local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
    return math.max(1, tonumber(oldest[2]) - cutoff)
end
redis.call('ZADD', KEYS[1], ms, ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[1])
return 0
"""


@lru_cache(maxsize=2)
def redis_client(url):
    return Redis.from_url(url, socket_connect_timeout=1, socket_timeout=1)


def allow_login_attempt(identifier):
    """Bound password verification across all replicas, including unknown identifiers."""
    if not settings.HADER_LIMIT_REDIS_URL:
        return not settings.HADER_REQUIRE_POLICIES
    key = "hader:login:" + salted_hmac("hader.login", identifier.strip().casefold(), algorithm="sha256").hexdigest()
    try:
        return redis_client(settings.HADER_LIMIT_REDIS_URL).register_script(_WINDOW)(
            keys=[key], args=[300000, 10, uuid4().hex]) == 0
    except RedisError:
        return False


class SharedWindow:
    def allow_request(self, request, view):
        if not settings.HADER_LIMIT_REDIS_URL:
            return super().allow_request(request, view)
        if self.rate is None:
            return True
        key = self.get_cache_key(request, view)
        if key is None:
            return True
        key = "hader:rate:" + sha256(key.encode()).hexdigest()
        try:
            self.remaining_ms = redis_client(settings.HADER_LIMIT_REDIS_URL).register_script(_WINDOW)(
                keys=[key], args=[self.duration * 1000, self.num_requests, uuid4().hex])
        except RedisError:
            self.remaining_ms = 1000
        return self.remaining_ms == 0

    def wait(self):
        if not settings.HADER_LIMIT_REDIS_URL:
            return super().wait()
        return self.remaining_ms / 1000


class SharedAnonRateThrottle(SharedWindow, AnonRateThrottle):
    pass


class SharedUserRateThrottle(SharedWindow, UserRateThrottle):
    pass
