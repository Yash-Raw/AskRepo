import { Redis } from "@upstash/redis";

let _redis: Redis | null = null;

/**
 * Returns a singleton Upstash Redis client.
 * Reuses the same connection for all callers to avoid
 * creating new HTTP clients on every request.
 */
export function getRedis(): Redis {
  if (_redis) {
    return _redis;
  }

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error("Redis configuration missing (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)");
  }

  _redis = new Redis({ url, token });
  return _redis;
}

/**
 * Returns true if Redis environment variables are configured.
 */
export function isRedisConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}
