import type { Hex } from "viem";
import { ServiceError } from "./response";
export type BindingRecord = {
  state: "IN_PROGRESS" | "CONFIRMED" | "FAILED";
  hash: Hex;
  nonce: number;
  raw?: Hex;
};
export type Lease = { key: string; token: string };
export interface BackendCoordinationStore {
  driver: "upstash" | "memory";
  ping(): Promise<void>;
  checkRateLimit(
    key: string,
    limit: number,
    windowSec: number,
  ): Promise<number>;
  acquireLock(key: string, ttlMs: number): Promise<Lease | null>;
  releaseLock(key: string, token: string): Promise<void>;
  getIdempotency(key: string): Promise<BindingRecord | null>;
  setIdempotency(
    key: string,
    value: BindingRecord,
    guard: Lease,
    journalKey?: string,
  ): Promise<void>;
}
const unavailable = () =>
  new ServiceError(
    "ERR_RATE_LIMITER_UNAVAILABLE",
    "Coordination service unavailable",
    5,
  );
const busy = () =>
  new ServiceError("ERR_LOCK_BUSY", "Signer or binding is busy", 2);
export class InMemoryStore implements BackendCoordinationStore {
  readonly driver = "memory";
  private windows = new Map<string, number[]>();
  private leases = new Map<string, { token: string; expires: number }>();
  private records = new Map<string, BindingRecord>();
  async ping() {}
  async checkRateLimit(key: string, limit: number, windowSec: number) {
    const now = Date.now(),
      window = windowSec * 1000;
    const times = (this.windows.get(key) ?? []).filter((t) => t > now - window);
    if (times.length >= limit)
      return Math.ceil((times[0] + window - now) / 1000);
    times.push(now);
    this.windows.set(key, times);
    return 0;
  }
  async acquireLock(key: string, ttlMs: number) {
    const prev = this.leases.get(key);
    if (prev && prev.expires > Date.now()) return null;
    const token = crypto.randomUUID();
    this.leases.set(key, { token, expires: Date.now() + ttlMs });
    return { key, token };
  }
  async releaseLock(key: string, token: string) {
    if (this.leases.get(key)?.token === token) this.leases.delete(key);
  }
  async getIdempotency(key: string) {
    return this.records.get(key) ?? null;
  }
  async setIdempotency(
    key: string,
    value: BindingRecord,
    guard: Lease,
    journalKey?: string,
  ) {
    const lease = this.leases.get(guard.key);
    if (lease?.token !== guard.token || lease.expires <= Date.now())
      throw busy();
    this.records.set(key, value);
    if (journalKey) this.records.set(journalKey, value);
  }
}
const slidingWindow = `local t=redis.call('TIME'); local n=t[1]*1000+math.floor(t[2]/1000)
local w=tonumber(ARGV[2]); redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',n-w)
if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[1]) then
 local oldest=redis.call('ZRANGE',KEYS[1],0,0,'WITHSCORES');return math.ceil((oldest[2]+w-n)/1000) end
redis.call('ZADD',KEYS[1],n,ARGV[3]);redis.call('PEXPIRE',KEYS[1],w);return 0`;
const unlock =
  "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0";
const fencedWrite =
  "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end for i=2,#KEYS do redis.call('SET',KEYS[i],ARGV[2]) end return 1";
export class UpstashRedisStore implements BackendCoordinationStore {
  readonly driver = "upstash";
  constructor(
    private url: string,
    private token: string,
  ) {}
  private async cmd(parts: (string | number)[]) {
    try {
      const r = await fetch(this.url, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + this.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(parts),
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      });
      const body = await r.json();
      if (!r.ok || body.error || !("result" in body)) throw unavailable();
      return body.result;
    } catch {
      throw unavailable();
    }
  }
  async ping() {
    if ((await this.cmd(["PING"])) !== "PONG") throw unavailable();
  }
  async checkRateLimit(key: string, limit: number, sec: number) {
    const n = await this.cmd([
      "EVAL",
      slidingWindow,
      1,
      key,
      limit,
      sec * 1000,
      crypto.randomUUID(),
    ]);
    if (!Number.isInteger(n) || n < 0) throw unavailable();
    return Number(n);
  }
  async acquireLock(key: string, ms: number) {
    const token = crypto.randomUUID();
    return (await this.cmd(["SET", key, token, "NX", "PX", ms])) === "OK"
      ? { key, token }
      : null;
  }
  async releaseLock(key: string, token: string) {
    await this.cmd(["EVAL", unlock, 1, key, token]);
  }
  async getIdempotency(key: string) {
    const raw = await this.cmd(["GET", key]);
    return raw === null ? null : (JSON.parse(raw) as BindingRecord);
  }
  async setIdempotency(
    key: string,
    value: BindingRecord,
    guard: Lease,
    journalKey?: string,
  ) {
    const keys = [guard.key, key, ...(journalKey ? [journalKey] : [])];
    if (
      (await this.cmd([
        "EVAL",
        fencedWrite,
        keys.length,
        ...keys,
        guard.token,
        JSON.stringify(value),
      ])) !== 1
    )
      throw busy();
  }
}
const local = new InMemoryStore();
export function coordinationStore(): BackendCoordinationStore {
  const url = process.env.UPSTASH_REDIS_REST_URL,
    token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return new UpstashRedisStore(url, token);
  if (process.env.NODE_ENV === "production" || url || token)
    throw unavailable();
  return local;
}
export async function withLock<T>(
  store: BackendCoordinationStore,
  key: string,
  ms: number,
  work: (lease: Lease) => Promise<T>,
): Promise<T> {
  const lease = await store.acquireLock(key, ms);
  if (!lease) throw busy();
  try {
    return await work(lease);
  } finally {
    await store.releaseLock(key, lease.token);
  }
}
export async function limit(
  store: BackendCoordinationStore,
  key: string,
  count: number,
  sec: number,
) {
  const wait = await store.checkRateLimit("cs:v22:limit:" + key, count, sec);
  if (wait)
    throw new ServiceError("ERR_RATE_LIMITED", "Rate limit reached", wait);
}
export function clientIp(r: Request) {
  return process.env.VERCEL === "1"
    ? r.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "unknown"
    : "local-shared";
}
