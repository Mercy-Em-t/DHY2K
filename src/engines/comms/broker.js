import { PriorityQueue } from '../../dsa/priorityQueue.js';
import { PRIORITY_RANK, DOMAIN_EVENT_ROUTES, buildMessageEnvelope } from './envelope.js';
import { IdempotencyStore, CircuitBreaker, computeBackoffMs } from './reliability.js';
import { createDefaultAdapters } from './adapters.js';

const CHANNEL_FALLBACKS = Object.freeze({
  WHATSAPP: 'EMAIL',
});

const DB_PRIORITY_MAP = Object.freeze({
  P0_CRITICAL: 'critical',
  P1_TRANSACTIONAL: 'high',
  P2_ENGAGEMENT: 'normal',
  P2_INTERACTIVE: 'normal',
  P3_MARKETING: 'low',
  P3_BULK: 'low',
});

const DB_STATUS_MAP = Object.freeze({
  QUEUED: 'queued',
  DELIVERED: 'sent',
  FAILED: 'failed',
  DEAD: 'dead',
});

export function createCommsBroker({
  adapters = null,
  db = null,
  maxRetries = 3,
  backoffConfig = {},
  circuitConfig = {},
  idempotencyTtlMs = 86_400_000,
  nowFn = Date.now,
  rng = Math.random,
  webhookSecret = 'whsec_local_dev',
} = {}) {
  const queue = new PriorityQueue();
  const idempotency = new IdempotencyStore({ ttlMs: idempotencyTtlMs, nowFn });
  const channelAdapters = adapters || createDefaultAdapters({ webhookSecret });
  const breakers = new Map();
  const dlq = [];
  const delivered = [];
  const retryHistory = [];

  function getBreaker(channel) {
    if (!breakers.has(channel)) {
      breakers.set(channel, new CircuitBreaker({ ...circuitConfig, nowFn }));
    }
    return breakers.get(channel);
  }

  function hasDurableDedup(key) {
    if (!key) return false;
    if (idempotency.has(key)) return true;
    if (!db) return false;
    try {
      const row = db
        .prepare('SELECT status, recorded_at_ms FROM comms_idempotency WHERE dedup_key = ?')
        .get(key);
      if (!row) return false;
      if (nowFn() - row.recorded_at_ms > idempotencyTtlMs) {
        return false;
      }
      idempotency.record(key, row.status);
      return true;
    } catch {
      return false;
    }
  }

  function recordDurableDedup(key, status = 'QUEUED') {
    if (!key) return;
    const now = nowFn();
    idempotency.record(key, status);
    if (!db) return;
    try {
      db.prepare(
        `INSERT OR REPLACE INTO comms_idempotency (dedup_key, status, recorded_at_ms)
         VALUES (?, ?, ?)`
      ).run(key, status, now);
    } catch {
      // Non-fatal dedup write error keeps broker resilient
    }
  }

  function persistOutbox(msg) {
    if (!db) return;
    const rank = PRIORITY_RANK[msg.priority] ?? 2;
    const createdMs =
      typeof msg.createdAtMs === 'number'
        ? msg.createdAtMs
        : msg.createdAt
        ? Date.parse(msg.createdAt) || nowFn()
        : nowFn();
    try {
      db.prepare(
        `INSERT OR REPLACE INTO comms_outbox
          (message_id, correlation_id, event_type, channel, priority, priority_rank, recipient, template_id, payload_json, status, retry_count, last_error, delivered_channel, used_fallback, created_at_ms, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
      ).run(
        msg.messageId,
        msg.correlationId,
        msg.eventType,
        msg.channel,
        msg.priority,
        rank,
        msg.recipient,
        msg.templateId,
        JSON.stringify(msg.payload || {}),
        msg.status,
        msg.retryCount || 0,
        msg.lastError || null,
        msg.deliveredChannel || null,
        msg.usedFallback ? 1 : 0,
        createdMs
      );
    } catch {
      // Non-fatal outbox write error keeps broker resilient
    }
  }

  function rowToEnvelope(row) {
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || '{}');
    } catch {
      payload = {};
    }
    const env = {
      messageId: row.message_id,
      correlationId: row.correlation_id,
      eventType: row.event_type,
      channel: row.channel,
      priority: row.priority,
      recipient: row.recipient,
      templateId: row.template_id,
      payload,
      status: row.status,
      retryCount: row.retry_count || 0,
      usedFallback: Boolean(row.used_fallback),
      createdAtMs: row.created_at_ms,
      createdAt: new Date(row.created_at_ms).toISOString(),
    };
    if (row.last_error) env.lastError = row.last_error;
    if (row.delivered_channel) env.deliveredChannel = row.delivered_channel;
    return env;
  }

  function hydrateFromDb() {
    if (!db) return;
    try {
      const minTs = nowFn() - idempotencyTtlMs;
      const dedupRows = db
        .prepare('SELECT dedup_key, status FROM comms_idempotency WHERE recorded_at_ms >= ?')
        .all(minTs);
      for (const r of dedupRows) {
        idempotency.record(r.dedup_key, r.status);
      }

      const pendingRows = db
        .prepare(
          `SELECT * FROM comms_outbox
           WHERE status IN ('QUEUED', 'FAILED')
           ORDER BY priority_rank ASC, created_at_ms ASC`
        )
        .all();
      for (const row of pendingRows) {
        queue.push(rowToEnvelope(row), row.priority_rank);
      }

      const deadRows = db
        .prepare("SELECT * FROM comms_outbox WHERE status = 'DEAD' ORDER BY created_at_ms ASC")
        .all();
      for (const row of deadRows) {
        dlq.push(rowToEnvelope(row));
      }
    } catch {
      // Tables may not exist in legacy test fixtures
    }
  }

  hydrateFromDb();

  function persistMessage(msg) {
    if (!db) return;
    persistOutbox(msg);
    try {
      db.prepare(
        `INSERT OR REPLACE INTO message_notifications
          (message_id, user_id, channel, type, priority, template_id, payload_json, status, retry_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        msg.messageId,
        null,
        msg.channel.toLowerCase(),
        msg.eventType,
        DB_PRIORITY_MAP[msg.priority] || 'normal',
        msg.templateId,
        JSON.stringify(msg.payload || {}),
        DB_STATUS_MAP[msg.status] || 'queued',
        msg.retryCount
      );
    } catch {
      // Non-fatal audit write error keeps broker resilient
    }
  }

  function enqueueEnvelope(msg) {
    const rank = PRIORITY_RANK[msg.priority] ?? 2;
    queue.push(msg, rank);
    persistMessage(msg);
  }

  function dispatchMessage(input, { skipIdempotency = false } = {}) {
    const msg = buildMessageEnvelope({ ...input, nowFn });
    const dedupKey = `${msg.correlationId}:${msg.channel}`;
    if (!skipIdempotency && hasDurableDedup(msg.correlationId)) {
      return { status: 'SKIPPED_DUPLICATE', message: null };
    }
    if (!skipIdempotency && hasDurableDedup(dedupKey)) {
      return { status: 'SKIPPED_DUPLICATE', message: null };
    }

    if (!skipIdempotency) {
      recordDurableDedup(msg.correlationId, 'QUEUED');
      recordDurableDedup(dedupKey, 'QUEUED');
    }

    enqueueEnvelope(msg);
    return { status: 'QUEUED', message: msg };
  }

  function publishEvent({ eventType, correlationId, recipient = 'system', payload = {} }) {
    const route = DOMAIN_EVENT_ROUTES[eventType];
    if (!route) return [];
    const results = [];
    for (const channel of route.channels) {
      const msg = buildMessageEnvelope({
        correlationId,
        eventType,
        channel,
        priority: route.priority,
        recipient,
        templateId: route.templateId,
        payload,
        nowFn,
      });
      const dedupKey = `${correlationId}:${channel}`;
      if (hasDurableDedup(dedupKey)) {
        results.push({ status: 'SKIPPED_DUPLICATE', channel, message: null });
        continue;
      }
      recordDurableDedup(dedupKey, 'QUEUED');
      enqueueEnvelope(msg);
      results.push({ status: 'QUEUED', channel, message: msg });
    }
    return results;
  }

  function escalateToAdminAlert(failedMsg, errorMessage) {
    // Avoid infinite recursion if ADMIN_ALERT itself exhausts retries
    if (failedMsg.channel === 'ADMIN_ALERT') return;
    const alertMsg = buildMessageEnvelope({
      correlationId: `dlq_alert_${failedMsg.messageId}`,
      eventType: 'API_DEGRADED',
      channel: 'ADMIN_ALERT',
      priority: 'P0_CRITICAL',
      recipient: 'ops',
      templateId: 'system_health_v1',
      payload: {
        failedMessageId: failedMsg.messageId,
        failedChannel: failedMsg.channel,
        eventType: failedMsg.eventType,
        error: errorMessage,
      },
      nowFn,
    });
    enqueueEnvelope(alertMsg);
  }

  async function processNext() {
    if (queue.size === 0) return null;
    const msg = queue.pop();

    let targetChannel = msg.channel;
    let usedFallback = false;
    const breaker = getBreaker(targetChannel);

    if (!breaker.canExecute()) {
      const fallback = CHANNEL_FALLBACKS[targetChannel];
      if (fallback && channelAdapters[fallback]) {
        targetChannel = fallback;
        usedFallback = true;
      } else {
        msg.status = 'DEAD';
        msg.lastError = `Circuit OPEN for channel ${msg.channel}`;
        dlq.push({ ...msg });
        persistMessage(msg);
        escalateToAdminAlert(msg, msg.lastError);
        return { outcome: 'DLQ', message: msg };
      }
    }

    const adapter = channelAdapters[targetChannel];
    if (!adapter) {
      msg.status = 'DEAD';
      msg.lastError = `No adapter registered for ${targetChannel}`;
      dlq.push({ ...msg });
      persistMessage(msg);
      return { outcome: 'DLQ', message: msg };
    }

    try {
      await adapter({ ...msg, deliveredChannel: targetChannel, usedFallback });
      if (!usedFallback) breaker.recordSuccess();
      msg.status = 'DELIVERED';
      msg.deliveredChannel = targetChannel;
      msg.usedFallback = usedFallback;
      delivered.push({ ...msg });
      persistMessage(msg);
      return { outcome: 'DELIVERED', message: msg };
    } catch (err) {
      const errorMessage = err?.message || String(err);
      if (!usedFallback) breaker.recordFailure();

      if (msg.retryCount < maxRetries) {
        const backoffMs = computeBackoffMs(msg.retryCount, { ...backoffConfig, rng });
        retryHistory.push({
          messageId: msg.messageId,
          channel: msg.channel,
          attempt: msg.retryCount + 1,
          backoffMs,
          error: errorMessage,
        });
        msg.retryCount += 1;
        msg.status = 'FAILED';
        persistMessage(msg);
        enqueueEnvelope(msg);
        return { outcome: 'RETRY', backoffMs, message: msg };
      }

      msg.status = 'DEAD';
      msg.lastError = errorMessage;
      dlq.push({ ...msg });
      persistMessage(msg);
      escalateToAdminAlert(msg, errorMessage);
      return { outcome: 'DLQ', message: msg };
    }
  }

  async function drainQueue(maxSteps = 1000) {
    const outcomes = [];
    let steps = 0;
    while (queue.size > 0 && steps < maxSteps) {
      outcomes.push(await processNext());
      steps += 1;
    }
    return outcomes;
  }

  function getDlq() {
    if (db) {
      try {
        return db
          .prepare("SELECT * FROM comms_outbox WHERE status = 'DEAD' ORDER BY created_at_ms ASC")
          .all()
          .map(rowToEnvelope);
      } catch {
        // Fallback to in-memory DLQ if table unavailable
      }
    }
    return [...dlq];
  }

  async function replayDlq(messageId = null) {
    const source = getDlq();
    const toReplay = messageId ? source.filter((m) => m.messageId === messageId) : [...source];
    for (const item of toReplay) {
      const idx = dlq.findIndex((d) => d.messageId === item.messageId);
      if (idx !== -1) dlq.splice(idx, 1);
      item.status = 'QUEUED';
      item.retryCount = 0;
      delete item.lastError;
      enqueueEnvelope(item);
    }
    if (toReplay.length > 0) {
      await drainQueue();
    }
    return { replayed: toReplay.length, remainingDlq: getDlq().length };
  }

  return {
    publishEvent,
    dispatchMessage,
    processNext,
    drainQueue,
    replayDlq,
    getDlq,
    getDelivered: () => [...delivered],
    getRetryHistory: () => [...retryHistory],
    getCircuitState: (channel) => getBreaker(channel).getState(),
  };
}
