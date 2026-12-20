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

  function persistMessage(msg) {
    if (!db) return;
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
    if (!skipIdempotency && idempotency.has(msg.correlationId)) {
      return { status: 'SKIPPED_DUPLICATE', message: null };
    }
    if (!skipIdempotency && idempotency.has(dedupKey)) {
      return { status: 'SKIPPED_DUPLICATE', message: null };
    }

    if (!skipIdempotency) {
      idempotency.record(msg.correlationId, 'QUEUED');
      idempotency.record(dedupKey, 'QUEUED');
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
      if (idempotency.has(dedupKey)) {
        results.push({ status: 'SKIPPED_DUPLICATE', channel, message: null });
        continue;
      }
      idempotency.record(dedupKey, 'QUEUED');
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

  async function replayDlq(messageId = null) {
    const toReplay = messageId ? dlq.filter((m) => m.messageId === messageId) : [...dlq];
    for (const item of toReplay) {
      const idx = dlq.indexOf(item);
      if (idx !== -1) dlq.splice(idx, 1);
      item.status = 'QUEUED';
      item.retryCount = 0;
      delete item.lastError;
      enqueueEnvelope(item);
    }
    if (toReplay.length > 0) {
      await drainQueue();
    }
    return { replayed: toReplay.length, remainingDlq: dlq.length };
  }

  return {
    publishEvent,
    dispatchMessage,
    processNext,
    drainQueue,
    replayDlq,
    getDlq: () => [...dlq],
    getDelivered: () => [...delivered],
    getRetryHistory: () => [...retryHistory],
    getCircuitState: (channel) => getBreaker(channel).getState(),
  };
}
