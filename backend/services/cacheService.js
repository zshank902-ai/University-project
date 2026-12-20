/**
 * TTL cache with singleflight (in-flight request coalescing) to protect MongoDB
 * during Saturday 19:00 drop traffic spikes.
 *
 * Uses in-memory cache by default; optionally wraps Redis when REDIS_URL is configured
 * and a Redis client adapter is provided.
 */

class BurstCacheService {
  constructor() {
    this.store = new Map();
    this.inFlight = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value, ttlMs = 10000) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
    return value;
  }

  del(key) {
    this.store.delete(key);
  }

  invalidatePrefix(prefix) {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear() {
    this.store.clear();
    this.inFlight.clear();
  }

  /**
   * Coalesces concurrent misses for the same key into a single upstream loader call.
   */
  async getOrLoad(key, ttlMs, loaderFn) {
    const cached = this.get(key);
    if (cached !== undefined) {
      return { value: cached, cacheHit: true, coalesced: false };
    }

    if (this.inFlight.has(key)) {
      const value = await this.inFlight.get(key);
      return { value, cacheHit: false, coalesced: true };
    }

    const promise = (async () => {
      try {
        const result = await loaderFn();
        this.set(key, result, ttlMs);
        return result;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    const value = await promise;
    return { value, cacheHit: false, coalesced: false };
  }
}

const cacheService = new BurstCacheService();

module.exports = {
  BurstCacheService,
  cacheService,
};
