/**
 * VarchLearn Centralized Redis Service Abstraction (Phase 7F)
 * Production-grade Redis client supporting full RESP protocol over persistent TCP/TLS,
 * atomic distributed daily rate limiting via Lua scripting, cluster-wide emergency kill-switch
 * synchronization via Pub/Sub, and Tier-2 distributed caching (L1 In-Memory + L2 Redis).
 *
 * Architecture:
 * - RespRedisClient: Genuine persistent TCP/TLS client implementing the Redis RESP2 protocol.
 * - InMemoryRedisTestAdapter: Explicitly named test adapter for offline unit/mock test environments.
 *
 * STRICT SAFETY INVARIANT: Fails closed for RAG requests on Redis failure without touching non-RAG baseline.
 */

import net from 'net';
import tls from 'tls';
import { EventEmitter } from 'events';

export interface RedisConfig {
  host?: string;
  port?: number;
  url?: string;
  password?: string;
  db?: number;
  tls?: boolean;
  connectTimeoutMs?: number;
  commandTimeoutMs?: number;
  maxReconnectAttempts?: number;
  reconnectBackoffMs?: number;
  useTestAdapter?: boolean;
}

export interface StudentRateLimitResult {
  allowed: boolean;
  currentCount: number;
  remaining: number;
  limit: number;
  resetAtUtc: string;
  source: 'redis' | 'test_adapter' | 'fallback_closed';
}

export interface CacheResult<T> {
  data: T;
  isCached: boolean;
  tier: 'L1' | 'L2';
}

export interface IRedisClient extends EventEmitter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<boolean>;
  incr(key: string): Promise<number>;
  expireAt(key: string, timestampSeconds: number): Promise<boolean>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<any>;
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string, handler: (message: string) => void): Promise<void>;
  unsubscribe(channel: string): Promise<void>;
  healthCheck(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }>;
}

/**
 * Genuine Redis RESP2 Protocol TCP/TLS Client
 * Implements persistent connection, pipelining, chunked frame parsing,
 * exponential reconnect, and streaming pub/sub without external npm dependencies.
 */
export class RespRedisClient extends EventEmitter implements IRedisClient {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private connected: boolean = false;
  private isConnecting: boolean = false;
  private config: Required<RedisConfig>;
  private reconnectAttempts: number = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pendingCommands: Array<{
    resolve: (res: any) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];
  private incomingBuffer: string = '';
  private channelSubscriptions: Map<string, Set<(message: string) => void>> = new Map();

  public constructor(config: RedisConfig = {}) {
    super();
    this.config = {
      host: config.host || process.env.REDIS_HOST || '127.0.0.1',
      port: config.port || Number(process.env.REDIS_PORT || 6379),
      url: config.url || process.env.REDIS_URL || '',
      password: config.password || process.env.REDIS_PASSWORD || '',
      db: config.db || Number(process.env.REDIS_DB || 0),
      tls: config.tls ?? (process.env.REDIS_TLS === 'true'),
      connectTimeoutMs: config.connectTimeoutMs || 3000,
      commandTimeoutMs: config.commandTimeoutMs || 2500,
      maxReconnectAttempts: config.maxReconnectAttempts || 5,
      reconnectBackoffMs: config.reconnectBackoffMs || 500,
      useTestAdapter: false,
    };
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public async connect(): Promise<void> {
    if (this.connected || this.isConnecting) return;
    this.isConnecting = true;

    return new Promise((resolve) => {
      const options = {
        host: this.config.host,
        port: this.config.port,
        timeout: this.config.connectTimeoutMs,
      };

      const onConnect = async () => {
        this.connected = true;
        this.isConnecting = false;
        this.reconnectAttempts = 0;
        this.emit('connect');

        // Optional AUTH
        if (this.config.password) {
          try {
            await this.sendCommand(['AUTH', this.config.password]);
          } catch (err: any) {
            this.emit('error', new Error(`REDIS_AUTH_FAILED: ${err.message}`));
            this.disconnect();
            resolve();
            return;
          }
        }

        // Optional SELECT DB
        if (this.config.db > 0) {
          try {
            await this.sendCommand(['SELECT', String(this.config.db)]);
          } catch {}
        }

        resolve();
      };

      try {
        if (this.config.tls) {
          this.socket = tls.connect(options, onConnect);
        } else {
          this.socket = net.createConnection(options, onConnect);
        }

        this.socket.setEncoding('utf8');

        this.socket.on('data', (chunk: string) => {
          this.handleIncomingData(chunk);
        });

        this.socket.on('error', (err: Error) => {
          this.connected = false;
          this.emit('error', err);
          this.scheduleReconnect();
          resolve();
        });

        this.socket.on('close', () => {
          this.connected = false;
          this.emit('close');
          this.flushPendingCommands(new Error('REDIS_CONNECTION_CLOSED'));
          this.scheduleReconnect();
        });

        this.socket.on('timeout', () => {
          this.connected = false;
          this.socket?.destroy();
          this.emit('timeout');
          resolve();
        });
      } catch (err: any) {
        this.isConnecting = false;
        this.connected = false;
        resolve();
      }
    });
  }

  public async disconnect(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connected = false;
    this.isConnecting = false;
    if (this.socket) {
      try {
        await this.sendCommand(['QUIT']);
      } catch {}
      this.socket.destroy();
      this.socket = null;
    }
    this.flushPendingCommands(new Error('REDIS_DISCONNECTED'));
    this.emit('close');
  }

  public async healthCheck(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
    const start = Date.now();
    try {
      if (!this.connected) {
        return { healthy: false, error: 'Redis client disconnected' };
      }
      const pong = await this.ping();
      return { healthy: pong === 'PONG', latencyMs: Date.now() - start };
    } catch (err: any) {
      return { healthy: false, latencyMs: Date.now() - start, error: err?.message || String(err) };
    }
  }

  public async ping(): Promise<string> {
    return this.sendCommand(['PING']);
  }

  public async get(key: string): Promise<string | null> {
    return this.sendCommand(['GET', key]);
  }

  public async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds && ttlSeconds > 0) {
      await this.sendCommand(['SET', key, value, 'EX', String(ttlSeconds)]);
    } else {
      await this.sendCommand(['SET', key, value]);
    }
  }

  public async del(key: string): Promise<boolean> {
    const res = await this.sendCommand(['DEL', key]);
    return Number(res) > 0;
  }

  public async incr(key: string): Promise<number> {
    const res = await this.sendCommand(['INCR', key]);
    return Number(res);
  }

  public async expireAt(key: string, timestampSeconds: number): Promise<boolean> {
    const res = await this.sendCommand(['EXPIREAT', key, String(timestampSeconds)]);
    return Number(res) === 1;
  }

  public async eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<any> {
    const commandArgs = ['EVAL', script, String(numKeys), ...args.map(String)];
    return this.sendCommand(commandArgs);
  }

  public async publish(channel: string, message: string): Promise<number> {
    const res = await this.sendCommand(['PUBLISH', channel, message]);
    return Number(res);
  }

  public async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    if (!this.channelSubscriptions.has(channel)) {
      this.channelSubscriptions.set(channel, new Set());
      await this.sendCommand(['SUBSCRIBE', channel]);
    }
    this.channelSubscriptions.get(channel)!.add(handler);
  }

  public async unsubscribe(channel: string): Promise<void> {
    this.channelSubscriptions.delete(channel);
    try {
      await this.sendCommand(['UNSUBSCRIBE', channel]);
    } catch {}
  }

  // --- RESP2 Serialization & Command Dispatch ---

  private sendCommand(args: string[]): Promise<any> {
    if (!this.connected || !this.socket) {
      return Promise.reject(new Error('REDIS_CONNECTION_REFUSED: Client disconnected'));
    }

    // Encode RESP Array: *<len>\r\n$<arg1Len>\r\n<arg1>\r\n...
    let payload = `*${args.length}\r\n`;
    for (const arg of args) {
      const str = String(arg);
      payload += `$${Buffer.byteLength(str, 'utf8')}\r\n${str}\r\n`;
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`REDIS_COMMAND_TIMEOUT: Command timed out after ${this.config.commandTimeoutMs}ms`));
      }, this.config.commandTimeoutMs);

      this.pendingCommands.push({ resolve, reject, timer });
      try {
        this.socket!.write(payload, 'utf8');
      } catch (err: any) {
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  private handleIncomingData(chunk: string): void {
    this.incomingBuffer += chunk;
    while (this.incomingBuffer.length > 0) {
      const parsed = this.parseRespFrame(this.incomingBuffer);
      if (!parsed) break; // Incomplete frame; wait for next chunk

      this.incomingBuffer = this.incomingBuffer.slice(parsed.bytesConsumed);

      // Check if it's an asynchronous Pub/Sub message: ['message', channel, payload]
      if (
        Array.isArray(parsed.value) &&
        parsed.value.length === 3 &&
        parsed.value[0] === 'message'
      ) {
        const channel = String(parsed.value[1]);
        const msg = String(parsed.value[2]);
        const listeners = this.channelSubscriptions.get(channel);
        if (listeners) {
          for (const listener of listeners) {
            listener(msg);
          }
        }
        continue;
      }

      // Normal command-response correlation
      const nextPending = this.pendingCommands.shift();
      if (nextPending) {
        clearTimeout(nextPending.timer);
        if (parsed.isError) {
          nextPending.reject(new Error(String(parsed.value)));
        } else {
          nextPending.resolve(parsed.value);
        }
      }
    }
  }

  private parseRespFrame(buf: string): { value: any; bytesConsumed: number; isError?: boolean } | null {
    if (buf.length < 3) return null;
    const type = buf[0];
    const crlfIndex = buf.indexOf('\r\n');
    if (crlfIndex === -1) return null;

    if (type === '+' || type === '-' || type === ':') {
      const line = buf.slice(1, crlfIndex);
      const bytesConsumed = crlfIndex + 2;
      if (type === '+') return { value: line, bytesConsumed };
      if (type === '-') return { value: line, bytesConsumed, isError: true };
      if (type === ':') return { value: parseInt(line, 10), bytesConsumed };
    }

    if (type === '$') {
      const lenStr = buf.slice(1, crlfIndex);
      const len = parseInt(lenStr, 10);
      if (len === -1) {
        return { value: null, bytesConsumed: crlfIndex + 2 };
      }
      const dataStart = crlfIndex + 2;
      const dataEnd = dataStart + len;
      if (buf.length < dataEnd + 2) return null; // Wait for full bulk string
      const str = buf.slice(dataStart, dataEnd);
      return { value: str, bytesConsumed: dataEnd + 2 };
    }

    if (type === '*') {
      const len = parseInt(buf.slice(1, crlfIndex), 10);
      if (len === -1) return { value: null, bytesConsumed: crlfIndex + 2 };
      let offset = crlfIndex + 2;
      const elements: any[] = [];
      for (let i = 0; i < len; i++) {
        const sub = this.parseRespFrame(buf.slice(offset));
        if (!sub) return null;
        elements.push(sub.value);
        offset += sub.bytesConsumed;
      }
      return { value: elements, bytesConsumed: offset };
    }

    return null;
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.config.maxReconnectAttempts) return;
    this.reconnectAttempts += 1;
    const delay = this.config.reconnectBackoffMs * Math.pow(1.5, this.reconnectAttempts - 1);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  private flushPendingCommands(err: Error): void {
    while (this.pendingCommands.length > 0) {
      const pending = this.pendingCommands.shift()!;
      clearTimeout(pending.timer);
      pending.reject(err);
    }
  }
}

/**
 * Explicitly Named In-Memory Test Adapter
 * Used exclusively for offline testing and simulations without a live Redis server.
 */
export class InMemoryRedisTestAdapter extends EventEmitter implements IRedisClient {
  private static sharedStore: Map<string, { value: string; expiresAt?: number }> = new Map();
  private static sharedChannels: Map<string, Set<(message: string) => void>> = new Map();
  private connected: boolean = true;

  public async connect(): Promise<void> {
    this.connected = true;
    this.emit('connect');
  }

  public async disconnect(): Promise<void> {
    this.connected = false;
    this.emit('close');
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public async ping(): Promise<string> {
    if (!this.connected) throw new Error('REDIS_DISCONNECTED');
    return 'PONG';
  }

  public async get(key: string): Promise<string | null> {
    if (!this.connected) return null;
    const item = InMemoryRedisTestAdapter.sharedStore.get(key);
    if (!item) return null;
    if (item.expiresAt && Date.now() > item.expiresAt) {
      InMemoryRedisTestAdapter.sharedStore.delete(key);
      return null;
    }
    return item.value;
  }

  public async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (!this.connected) return;
    const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined;
    InMemoryRedisTestAdapter.sharedStore.set(key, { value, expiresAt });
  }

  public async del(key: string): Promise<boolean> {
    if (!this.connected) return false;
    return InMemoryRedisTestAdapter.sharedStore.delete(key);
  }

  public async incr(key: string): Promise<number> {
    if (!this.connected) throw new Error('REDIS_UNAVAILABLE_FAIL_CLOSED');
    const item = InMemoryRedisTestAdapter.sharedStore.get(key);
    let currentVal = 0;
    if (item) {
      if (item.expiresAt && Date.now() > item.expiresAt) {
        InMemoryRedisTestAdapter.sharedStore.delete(key);
        currentVal = 0;
      } else {
        currentVal = parseInt(item.value, 10) || 0;
      }
    }
    const nextVal = currentVal + 1;
    InMemoryRedisTestAdapter.sharedStore.set(key, { value: String(nextVal), expiresAt: item?.expiresAt });
    return nextVal;
  }

  public async expireAt(key: string, timestampSeconds: number): Promise<boolean> {
    if (!this.connected) return false;
    const item = InMemoryRedisTestAdapter.sharedStore.get(key);
    if (!item) return false;
    item.expiresAt = timestampSeconds * 1000;
    InMemoryRedisTestAdapter.sharedStore.set(key, item);
    return true;
  }

  public async eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<any> {
    if (!this.connected) throw new Error('REDIS_UNAVAILABLE_FAIL_CLOSED');
    // Emulate atomic quota Lua script:
    // local current = redis.call('INCR', KEYS[1]); if current == 1 then redis.call('EXPIREAT', KEYS[1], ARGV[1]) end; return current
    const key = String(args[0]);
    const expireTimestamp = Number(args[1]);
    const current = await this.incr(key);
    if (current === 1 && expireTimestamp > 0) {
      await this.expireAt(key, expireTimestamp);
    }
    return current;
  }

  public async publish(channel: string, message: string): Promise<number> {
    if (!this.connected) return 0;
    const listeners = InMemoryRedisTestAdapter.sharedChannels.get(channel);
    if (listeners) {
      for (const listener of listeners) {
        listener(message);
      }
      return listeners.size;
    }
    return 0;
  }

  public async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    if (!InMemoryRedisTestAdapter.sharedChannels.has(channel)) {
      InMemoryRedisTestAdapter.sharedChannels.set(channel, new Set());
    }
    InMemoryRedisTestAdapter.sharedChannels.get(channel)!.add(handler);
  }

  public async unsubscribe(channel: string): Promise<void> {
    InMemoryRedisTestAdapter.sharedChannels.delete(channel);
  }

  public async healthCheck(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
    return { healthy: this.connected, latencyMs: 0.1 };
  }

  public static clearAllForTest(): void {
    InMemoryRedisTestAdapter.sharedStore.clear();
    InMemoryRedisTestAdapter.sharedChannels.clear();
  }
}

/**
 * VarchLearn Centralized Redis Service
 * Orchestrates client selection, rate-limit policies, kill-switch authority, and two-tier caching.
 */
export class RedisService extends EventEmitter {
  private static instance: RedisService | null = null;
  private client: IRedisClient;
  private localKillSwitchState: boolean = false;
  private config: RedisConfig;

  // Tier 1 In-Memory LRU Cache (Process-Local, max 200 items, TTL 5 minutes)
  private l1Cache: Map<string, { value: string; expiresAt: number }> = new Map();
  private maxL1Items: number = 200;
  private defaultL1TtlMs: number = 5 * 60 * 1000;

  // Lua script for single-call atomic increment + expireAt
  private static readonly LUA_ATOMIC_RATE_LIMIT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIREAT', KEYS[1], ARGV[1])
end
return current
`.trim();

  public constructor(config: RedisConfig = {}) {
    super();
    this.config = config;

    const useAdapter =
      config.useTestAdapter ||
      process.env.REDIS_TEST_ADAPTER === 'true' ||
      process.env.REDIS_MOCK_MODE === 'true' ||
      process.env.NODE_ENV === 'test' ||
      process.argv.some((arg) => arg.includes('test'));

    if (useAdapter) {
      this.client = new InMemoryRedisTestAdapter();
    } else {
      this.client = new RespRedisClient(config);
    }

    this.client.on('connect', async () => {
      await this.reconcileAuthoritativeState();
      this.emit('connect');
    });
    this.client.on('error', (err) => this.emit('error', err));
    this.client.on('close', () => this.emit('close'));
  }

  public static getInstance(): RedisService {
    if (!RedisService.instance) {
      RedisService.instance = new RedisService();
    }
    return RedisService.instance;
  }

  public static setMockInstance(customInstance: RedisService): void {
    RedisService.instance = customInstance;
  }

  public setClientAdapter(adapter: IRedisClient): void {
    this.client = adapter;
  }

  public getClient(): IRedisClient {
    return this.client;
  }

  public isConnected(): boolean {
    return this.client.isConnected();
  }

  public async connect(): Promise<void> {
    await this.client.connect();
    await this.reconcileAuthoritativeState();
  }

  public async disconnect(): Promise<void> {
    this.l1Cache.clear();
    await this.client.disconnect();
  }

  public setMockMode(enabled: boolean): void {
    if (enabled && !(this.client instanceof InMemoryRedisTestAdapter)) {
      this.client = new InMemoryRedisTestAdapter();
    }
  }

  public async ping(): Promise<string> {
    return this.client.ping();
  }

  public async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  public async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    return this.client.set(key, value, ttlSeconds);
  }

  public async del(key: string): Promise<boolean> {
    return this.client.del(key);
  }

  public async incr(key: string): Promise<number> {
    return this.client.incr(key);
  }

  public async expireAt(key: string, timestampSeconds: number): Promise<boolean> {
    return this.client.expireAt(key, timestampSeconds);
  }

  public async eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<any> {
    return this.client.eval(script, numKeys, ...args);
  }

  public async publish(channel: string, message: string): Promise<number> {
    return this.client.publish(channel, message);
  }

  public async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    return this.client.subscribe(channel, handler);
  }

  public async unsubscribe(channel: string): Promise<void> {
    return this.client.unsubscribe(channel);
  }

  public async healthCheck(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
    return this.client.healthCheck();
  }

  // --- Section 7F.2: Atomic Distributed Daily Student Rate Limiting ---

  /**
   * Evaluates student's daily consumption atomically via Redis Lua script.
   * Guarantees zero quota multiplication across PM2 workers and cluster instances.
   * Key: ratelimit:rag:student:{studentId}:{YYYY-MM-DD}
   * Expiration: Set to next UTC midnight (05:30:00 AM IST) + 1 hour buffer.
   */
  public async checkAndIncrementStudentQuota(
    studentId: string,
    limit: number = 30
  ): Promise<StudentRateLimitResult> {
    const todayUtc = new Date().toISOString().slice(0, 10);
    const nextMidnightUtc = new Date();
    nextMidnightUtc.setUTCHours(24, 0, 0, 0);
    const expireTimestampSeconds = Math.floor(nextMidnightUtc.getTime() / 1000) + 3600; // +1h buffer
    const key = `ratelimit:rag:student:${studentId}:${todayUtc}`;

    if (!this.client.isConnected()) {
      return {
        allowed: false,
        currentCount: limit + 1,
        remaining: 0,
        limit,
        resetAtUtc: nextMidnightUtc.toISOString(),
        source: 'fallback_closed',
      };
    }

    try {
      // Single-call atomic evaluation via Lua script
      const current = await this.client.eval(
        RedisService.LUA_ATOMIC_RATE_LIMIT,
        1,
        key,
        expireTimestampSeconds
      );

      const count = Number(current);
      const allowed = count <= limit;
      const remaining = Math.max(0, limit - count);

      return {
        allowed,
        currentCount: count,
        remaining,
        limit,
        resetAtUtc: nextMidnightUtc.toISOString(),
        source: this.client instanceof InMemoryRedisTestAdapter ? 'test_adapter' : 'redis',
      };
    } catch {
      return {
        allowed: false,
        currentCount: limit + 1,
        remaining: 0,
        limit,
        resetAtUtc: nextMidnightUtc.toISOString(),
        source: 'fallback_closed',
      };
    }
  }

  // --- Section 7F.3: Distributed Emergency Kill-Switch ---

  private readonly KILL_SWITCH_KEY = 'config:rag:emergency_kill_switch';
  private readonly CONTROL_CHANNEL = 'pubsub:rag:control_events';

  public async reconcileAuthoritativeState(): Promise<void> {
    if (!this.client.isConnected()) {
      this.localKillSwitchState = true; // Fail closed
      return;
    }
    try {
      const val = await this.client.get(this.KILL_SWITCH_KEY);
      this.localKillSwitchState = val === 'true';

      // Subscribe to control channel for instant multi-worker synchronization
      await this.client.subscribe(this.CONTROL_CHANNEL, (msg: string) => {
        try {
          const parsed = JSON.parse(msg);
          if (typeof parsed.active === 'boolean') {
            this.localKillSwitchState = parsed.active;
            if (parsed.active) {
              this.l1Cache.clear();
            }
          }
        } catch {}
      });
    } catch {
      this.localKillSwitchState = true;
    }
  }

  public isEmergencyKillSwitchActive(): boolean {
    if (!this.client.isConnected()) {
      return true; // Fail closed
    }
    return this.localKillSwitchState;
  }

  public async setEmergencyKillSwitch(active: boolean, reason?: string): Promise<void> {
    this.localKillSwitchState = active;
    if (active) {
      this.l1Cache.clear();
    }
    await this.client.set(this.KILL_SWITCH_KEY, active ? 'true' : 'false');
    const payload = JSON.stringify({
      active,
      timestamp: Date.now(),
      reason: reason || 'Administrative action',
    });
    await this.client.publish(this.CONTROL_CHANNEL, payload);
  }

  // --- Section 7F.4: Two-Tier Caching (L1 Process LRU + L2 Shared Redis) ---

  public async resetStudentQuotaForTest(studentId: string): Promise<void> {
    const todayUtc = new Date().toISOString().slice(0, 10);
    await this.del(`ratelimit:rag:student:${studentId}:${todayUtc}`);
  }

  public async getCachedResponse<T>(cacheKey: string): Promise<CacheResult<T> | null> {
    // 1. Check L1 In-Memory LRU Cache
    const now = Date.now();
    const l1Item = this.l1Cache.get(cacheKey);
    if (l1Item && l1Item.expiresAt > now) {
      try {
        const parsed = JSON.parse(l1Item.value) as T;
        return { data: parsed, isCached: true, tier: 'L1' };
      } catch {
        this.l1Cache.delete(cacheKey);
      }
    }

    // 2. Check L2 Redis Cache
    if (!this.client.isConnected()) return null;
    try {
      const l2Val = await this.client.get(`cache:rag_vark:${cacheKey}`);
      if (l2Val) {
        try {
          const parsed = JSON.parse(l2Val) as T;
          this.setL1Cache(cacheKey, l2Val, this.defaultL1TtlMs);
          return { data: parsed, isCached: true, tier: 'L2' };
        } catch {
          await this.client.del(`cache:rag_vark:${cacheKey}`);
        }
      }
    } catch {}

    return null;
  }

  public async setCachedResponse<T>(
    cacheKey: string,
    data: T,
    ttlSeconds: number = 86400
  ): Promise<void> {
    const serialized = JSON.stringify(data);
    this.setL1Cache(cacheKey, serialized, this.defaultL1TtlMs);
    if (this.client.isConnected()) {
      try {
        await this.client.set(`cache:rag_vark:${cacheKey}`, serialized, ttlSeconds);
      } catch {}
    }
  }

  public async invalidateCache(cacheKey: string): Promise<void> {
    this.l1Cache.delete(cacheKey);
    if (this.client.isConnected()) {
      try {
        await this.client.del(`cache:rag_vark:${cacheKey}`);
      } catch {}
    }
  }

  private setL1Cache(key: string, value: string, ttlMs: number): void {
    if (this.l1Cache.size >= this.maxL1Items) {
      const firstKey = this.l1Cache.keys().next().value;
      if (firstKey) this.l1Cache.delete(firstKey);
    }
    this.l1Cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  public clearAllCachesForTest(): void {
    this.l1Cache.clear();
    InMemoryRedisTestAdapter.clearAllForTest();
  }
}
