/**
 * Slows down password guessing: after too many wrong passwords for one email
 * address, further attempts are refused for a while, even with the right
 * password. In memory (one server), so a restart clears it.
 *
 * Keyed by email address rather than IP, because behind the host's proxy
 * every request would otherwise look like it came from the same IP.
 */
export interface LoginGuard {
  /** Seconds left in a lockout, or 0 when attempts are allowed. */
  wait(key: string): number;
  /** Record a wrong password. */
  fail(key: string): void;
  /** Record a good sign-in, clearing the count. */
  ok(key: string): void;
}

export function loginGuard(opts: { max?: number; windowMs?: number; now?: () => number } = {}): LoginGuard {
  const max = opts.max ?? 5;
  const windowMs = opts.windowMs ?? 15 * 60_000;
  const now = opts.now ?? Date.now;
  const seen = new Map<string, { n: number; since: number; until: number }>();
  /** A lockout that has ended, or failures from so long ago they no longer count. */
  const stale = (e: { since: number; until: number }, t: number) => (e.until > 0 ? e.until <= t : t - e.since > windowMs);
  const norm = (k: string) => String(k ?? "").trim().toLowerCase().slice(0, 200);

  return {
    wait(key) {
      const e = seen.get(norm(key));
      if (!e || e.until <= now()) return 0;
      return Math.ceil((e.until - now()) / 1000);
    },
    fail(key) {
      const k = norm(key);
      const t = now();
      if (seen.size > 10_000) for (const [id, x] of seen) if (stale(x, t)) seen.delete(id);
      let e = seen.get(k);
      if (e && e.until > t) return; // already locked: attempts during a lockout don't extend it
      if (!e || stale(e, t)) e = { n: 0, since: t, until: 0 };
      e.n += 1;
      if (e.n >= max) e.until = t + windowMs;
      seen.set(k, e);
    },
    ok(key) { seen.delete(norm(key)); },
  };
}

/** "Try again in 12 minutes." */
export function waitMessage(seconds: number): string {
  const m = Math.max(1, Math.ceil(seconds / 60));
  return `Too many sign-in attempts. Try again in ${m} ${m === 1 ? "minute" : "minutes"}.`;
}
