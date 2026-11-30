/**
 * Best-effort fixed-window limiter kept in isolate memory. Cloudflare's
 * Rate Limiting binding is eventually consistent (bursts can pass before it
 * kicks in), so this gives an immediate per-isolate cap in front of it.
 */
export class WindowLimiter {
  private readonly hits = new Map<string, { count: number; windowStart: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 5000,
  ) {}

  allow(key: string, now: number): boolean {
    const entry = this.hits.get(key);
    if (entry === undefined || now - entry.windowStart >= this.windowMs) {
      if (this.hits.size >= this.maxKeys) this.prune(now);
      this.hits.set(key, { count: 1, windowStart: now });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.limit;
  }

  private prune(now: number): void {
    for (const [key, entry] of this.hits) {
      if (now - entry.windowStart >= this.windowMs) this.hits.delete(key);
    }
    if (this.hits.size >= this.maxKeys) this.hits.clear();
  }
}
