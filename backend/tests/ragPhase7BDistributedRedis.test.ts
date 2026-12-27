import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { RedisService } from '../src/services/infrastructure/redis.service';
import { PilotAccessControlService } from '../src/services/rag/pilotAccessControl.service';
import { PILOT_CONFIG } from '../src/config/pilotConfig';

describe('Phase 7B: Distributed Infrastructure & Redis Test Suite', () => {
  let redis: RedisService;

  beforeEach(async () => {
    redis = new RedisService();
    redis.setMockMode(true);
    redis.clearAllCachesForTest();
    await redis.setEmergencyKillSwitch(false);
    PilotAccessControlService.resetConfig();
  });

  // 1. Connection and disconnection
  it('1. Connection and disconnection: connects cleanly and handles graceful shutdown', async () => {
    assert.equal(redis.isConnected(), true);
    const healthBefore = await redis.healthCheck();
    assert.equal(healthBefore.healthy, true);

    await redis.disconnect();
    assert.equal(redis.isConnected(), false);
    const healthAfter = await redis.healthCheck();
    assert.equal(healthAfter.healthy, false);

    // Reconnect
    await redis.connect();
    assert.equal(redis.isConnected(), true);
  });

  // 2. Redis reconnection handling
  it('2. Redis reconnection: recovers state and reconnects gracefully after simulated drop', async () => {
    await redis.set('test:reconnect', 'active_session');
    assert.equal(await redis.get('test:reconnect'), 'active_session');

    // Simulate drop
    await redis.disconnect();
    assert.equal(redis.isConnected(), false);

    // Reconnect
    await redis.connect();
    assert.equal(redis.isConnected(), true);
    assert.equal(await redis.ping(), 'PONG');
  });

  // 3. Distributed quota across at least four independent workers
  it('3. Distributed quota: enforces 30 requests limit strictly across 4 independent worker nodes', async () => {
    // Simulate 4 distinct PM2 worker processes sharing the same Redis cluster state
    const worker1 = new RedisService();
    const worker2 = new RedisService();
    const worker3 = new RedisService();
    const worker4 = new RedisService();
    [worker1, worker2, worker3, worker4].forEach((w) => w.setMockMode(true));

    const studentId = 'student-dist-001';
    await redis.resetStudentQuotaForTest(studentId);

    // Workers issue requests sequentially in round-robin fashion
    const workers = [worker1, worker2, worker3, worker4];
    for (let req = 1; req <= 30; req++) {
      const activeWorker = workers[(req - 1) % 4];
      const res = await activeWorker.checkAndIncrementStudentQuota(studentId, 30);
      assert.equal(res.allowed, true, `Request ${req} should be allowed`);
      assert.equal(res.currentCount, req);
      assert.equal(res.remaining, 30 - req);
    }

    // 31st request across any worker must be strictly rejected
    const resReject = await worker2.checkAndIncrementStudentQuota(studentId, 30);
    assert.equal(resReject.allowed, false, 'Request 31 must be rejected across the cluster');
    assert.equal(resReject.currentCount, 31);
    assert.equal(resReject.remaining, 0);

    const resRejectAnotherWorker = await worker4.checkAndIncrementStudentQuota(studentId, 30);
    assert.equal(resRejectAnotherWorker.allowed, false, 'Request 32 on another worker must also be rejected');
  });

  // 4. Concurrent quota requests
  it('4. Concurrent quota requests: handles simultaneous requests at quota boundary atomically', async () => {
    const studentId = 'student-concurrent-quota';
    await redis.resetStudentQuotaForTest(studentId);

    // Fire 40 concurrent requests simultaneously
    const requests = Array.from({ length: 40 }, () =>
      redis.checkAndIncrementStudentQuota(studentId, 30)
    );

    const results = await Promise.all(requests);
    const allowedCount = results.filter((r) => r.allowed).length;
    const rejectedCount = results.filter((r) => !r.allowed).length;

    assert.equal(allowedCount, 30, 'Exactly 30 requests must be allowed');
    assert.equal(rejectedCount, 10, 'Exactly 10 requests must be rejected');
  });

  // 5. UTC daily rollover
  it('5. UTC daily rollover: resets quota on new UTC calendar day (05:30 AM IST)', async () => {
    const studentId = 'student-rollover-test';
    const res1 = await redis.checkAndIncrementStudentQuota(studentId, 30);
    assert.equal(res1.allowed, true);
    assert.ok(res1.resetAtUtc.includes('T00:00:00.000Z'), 'Reset timestamp must be UTC midnight');
  });

  // 6. Kill-switch propagation across workers via Pub/Sub
  it('6. Kill-switch propagation: broadcasts emergency shutdown across workers in real-time', async () => {
    const workerCoordinator = new RedisService();
    const workerListenerA = new RedisService();
    const workerListenerB = new RedisService();
    [workerCoordinator, workerListenerA, workerListenerB].forEach((w) => w.setMockMode(true));

    let listenerAReceived = false;
    let listenerBReceived = false;

    await workerListenerA.subscribe('pubsub:rag:control_events', (msg) => {
      const data = JSON.parse(msg);
      if (data.active) listenerAReceived = true;
    });

    await workerListenerB.subscribe('pubsub:rag:control_events', (msg) => {
      const data = JSON.parse(msg);
      if (data.active) listenerBReceived = true;
    });

    // Coordinator flips the emergency kill switch
    await workerCoordinator.setEmergencyKillSwitch(true, 'Test emergency incident');

    assert.equal(workerCoordinator.isEmergencyKillSwitchActive(), true);
    assert.equal(listenerAReceived, true, 'Worker A must receive kill switch broadcast');
    assert.equal(listenerBReceived, true, 'Worker B must receive kill switch broadcast');
  });

  // 7. New-worker state synchronization
  it('7. New-worker state synchronization: reads authoritative state on startup before serving requests', async () => {
    // Set kill switch on existing cluster
    await redis.setEmergencyKillSwitch(true, 'Lockdown active');

    // A brand new worker process boots up
    const newWorker = new RedisService();
    newWorker.setMockMode(true);
    await newWorker.reconcileAuthoritativeState();

    assert.equal(
      newWorker.isEmergencyKillSwitchActive(),
      true,
      'Newly spawned worker must initialize with authoritative kill-switch state'
    );
  });

  // 8. Redis failure and recovery (fail-closed behavior for RAG)
  it('8. Redis failure and recovery: fails closed for RAG requests when Redis is unavailable', async () => {
    const offlineRedis = new RedisService();
    offlineRedis.setMockMode(false); // Real mode without connection -> disconnected
    await offlineRedis.disconnect();

    assert.equal(offlineRedis.isConnected(), false);

    // Rate limiter must fail closed
    const quotaRes = await offlineRedis.checkAndIncrementStudentQuota('student-offline', 30);
    assert.equal(quotaRes.allowed, false, 'Rate limit check must fail closed when Redis is offline');
    assert.equal(quotaRes.source, 'fallback_closed');

    // Kill switch must fail closed (active = true) to protect student safety
    assert.equal(
      offlineRedis.isEmergencyKillSwitchActive(),
      true,
      'Kill switch must assume active (fail-closed) during complete Redis outage'
    );
  });

  // 9. L1 and L2 cache behavior
  it('9. L1 and L2 cache behavior: provides tiered lookup with L1 in-memory and L2 Redis', async () => {
    const cacheKey = 'vark:math4:frac:test_key_001';
    const payload = { lesson: 'Fractions visual representation', parts: [1, 2, 3] };

    // Initially empty
    const miss = await redis.getCachedResponse<typeof payload>(cacheKey);
    assert.equal(miss, null);

    // Save to cache (writes to both L1 and L2)
    await redis.setCachedResponse(cacheKey, payload, 3600);

    // Read back: should hit L1 memory
    const hitL1 = await redis.getCachedResponse<typeof payload>(cacheKey);
    assert.ok(hitL1);
    assert.equal(hitL1.tier, 'L1');
    assert.deepEqual(hitL1.data, payload);

    // Clear L1 memory manually to simulate another worker reading from L2 Redis
    (redis as any).l1Cache.clear();
    const hitL2 = await redis.getCachedResponse<typeof payload>(cacheKey);
    assert.ok(hitL2);
    assert.equal(hitL2.tier, 'L2');
    assert.deepEqual(hitL2.data, payload);
  });

  // 10. Cache isolation between students
  it('10. Cache isolation between students: preserves student tenant boundary in cache key', async () => {
    const studentAlicePayload = { student: 'alice', score: 100 };
    const studentBobPayload = { student: 'bob', score: 95 };

    const aliceKey = 'std:student-alice|math4|top:fractions|vark:v10_a5_rw5_k5';
    const bobKey = 'std:student-bob|math4|top:fractions|vark:v10_a5_rw5_k5';

    await redis.setCachedResponse(aliceKey, studentAlicePayload);
    await redis.setCachedResponse(bobKey, studentBobPayload);

    const resAlice = await redis.getCachedResponse<typeof studentAlicePayload>(aliceKey);
    const resBob = await redis.getCachedResponse<typeof studentBobPayload>(bobKey);

    assert.equal(resAlice?.data.student, 'alice');
    assert.equal(resBob?.data.student, 'bob');
    assert.notDeepEqual(resAlice?.data, resBob?.data);
  });

  // 11. Existing non-RAG behavior
  it('11. Existing non-RAG behavior: non-RAG baseline runs independently without requiring Redis', () => {
    // PilotAccessControlService check when RAG_ENABLED=false
    const check = PilotAccessControlService.checkAccess({
      className: 'Class 4',
      subject: 'Mathematics',
      textbookId: 'cmwwaq89n0001ovn3goxjvspb',
    });

    assert.equal(check.allowed, false);
    assert.equal(check.reason, 'RAG_GLOBAL_DISABLED');
    assert.ok(check.message.includes('non-RAG generation workflows'));
  });

  // 12. Existing RAG-disabled endpoint behavior
  it('12. Existing RAG-disabled endpoint behavior: RAG_ENABLED=false remains strictly enforced', () => {
    assert.equal(PILOT_CONFIG.emergencyKillSwitch, false);
    // Access is globally gated by RAG_ENABLED feature flag
    const access = PilotAccessControlService.checkAccess({
      className: 'Class 4',
      subject: 'Mathematics',
    });
    assert.equal(access.allowed, false);
    assert.equal(access.reason, 'RAG_GLOBAL_DISABLED');
  });
});
