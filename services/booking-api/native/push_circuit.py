"""Shared circuit breaker for transient push provider failures."""
from hashlib import sha256

from django.conf import settings
from redis import RedisError

from .limits import redis_client

_ALLOW = """
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
if redis.call('EXISTS', KEYS[2]) == 0 then return 1 end
return redis.call('SET', KEYS[3], '1', 'NX', 'EX', 20) and 1 or 0
"""

_RECORD = """
if ARGV[1] == '1' then
    local n = redis.call('INCR', KEYS[4])
    redis.call('EXPIRE', KEYS[4], 60)
    if n >= 5 or redis.call('EXISTS', KEYS[2]) == 1 then
        redis.call('SET', KEYS[1], '1', 'EX', 30)
        redis.call('SET', KEYS[2], '1', 'EX', 90)
        redis.call('DEL', KEYS[3])
    end
elseif redis.call('EXISTS', KEYS[1]) == 0 then
    redis.call('DEL', KEYS[2], KEYS[3], KEYS[4])
end
return 1
"""


class PushCircuit:
    def __init__(self, provider):
        prefix = "hader:push:" + sha256((provider or "").encode()).hexdigest()
        self.keys = [prefix + suffix for suffix in (":open", ":recover", ":probe", ":failures")]
        self.url = settings.HADER_PUSH_CIRCUIT_REDIS_URL

    def allow(self):
        if not self.url:
            return True
        try:
            return bool(redis_client(self.url).register_script(_ALLOW)(keys=self.keys))
        except RedisError:
            return False

    def record(self, failed):
        if self.url:
            try:
                redis_client(self.url).register_script(_RECORD)(keys=self.keys, args=[int(failed)])
            except RedisError:
                # Delivery state remains in PostgreSQL even if the breaker is unavailable.
                pass
