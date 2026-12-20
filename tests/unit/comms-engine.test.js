// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  createCommsBroker,
  createDefaultAdapters,
  computeBackoffMs,
  verifyOutboundWebhook,
} from '../../src/engines/comms/index.js';
import { createAppServer } from '../../server/app.js';

describe('Phase 5 — Networking & Communication Engine (Doc 02)', () => {
  it('enqueues unified envelopes and drains in strict P0 -> P1 -> P2 -> P3 priority order', async () => {
    const order = [];
    const adapters = createDefaultAdapters({
      onDeliver: (msg) => order.push(`${msg.priority}:${msg.correlationId}`),
    });
    const broker = createCommsBroker({ adapters });

    broker.dispatchMessage({ correlationId: 'c3', channel: 'EMAIL', eventType: 'NEWSLETTER_SUBSCRIBED', priority: 'P3_MARKETING', recipient: 'a@b.co', payload: {} });
    broker.dispatchMessage({ correlationId: 'c2', channel: 'IN_APP', eventType: 'PROMO_ANNOUNCED', priority: 'P2_ENGAGEMENT', recipient: 'u1', payload: {} });
    broker.dispatchMessage({ correlationId: 'c1', channel: 'EMAIL', eventType: 'ORDER_CREATED', priority: 'P1_TRANSACTIONAL', recipient: 'u1', payload: {} });
    broker.dispatchMessage({ correlationId: 'c0', channel: 'ADMIN_ALERT', eventType: 'API_DEGRADED', priority: 'P0_CRITICAL', recipient: 'ops', payload: {} });

    await broker.drainQueue();

    expect(order).toEqual([
      'P0_CRITICAL:c0',
      'P1_TRANSACTIONAL:c1',
      'P2_ENGAGEMENT:c2',
      'P3_MARKETING:c3',
    ]);

    const delivered = broker.getDelivered();
    expect(delivered[0]).toMatchObject({
      priority: 'P0_CRITICAL',
      channel: 'ADMIN_ALERT',
      eventType: 'API_DEGRADED',
      status: 'DELIVERED',
      retryCount: 0,
    });
    expect(delivered[0].eventId).toBeTruthy();
    expect(delivered[0].messageId).toBeTruthy();
    expect(delivered[0].timestamp).toBeTruthy();
  });

  it('deduplicates duplicate correlationIds within 24h TTL and allows re-dispatch after expiry', async () => {
    let now = 1_700_000_000_000;
    const deliveries = [];
    const broker = createCommsBroker({
      nowFn: () => now,
      adapters: createDefaultAdapters({ onDeliver: (m) => deliveries.push(m) }),
    });

    const first = broker.dispatchMessage({
      correlationId: 'evt_dup_1',
      channel: 'EMAIL',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: 'babe@dollhouse.ke',
      payload: { orderId: 'ord_1' },
    });
    const dup = broker.dispatchMessage({
      correlationId: 'evt_dup_1',
      channel: 'EMAIL',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: 'babe@dollhouse.ke',
      payload: { orderId: 'ord_1' },
    });

    expect(first.status).toBe('QUEUED');
    expect(dup.status).toBe('SKIPPED_DUPLICATE');
    await broker.drainQueue();
    expect(deliveries).toHaveLength(1);

    // Advance past 24h TTL
    now += 86_400_001;
    const afterTtl = broker.dispatchMessage({
      correlationId: 'evt_dup_1',
      channel: 'EMAIL',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: 'babe@dollhouse.ke',
      payload: { orderId: 'ord_1' },
    });
    expect(afterTtl.status).toBe('QUEUED');
    await broker.drainQueue();
    expect(deliveries).toHaveLength(2);
  });

  it('routes all 6 domain events to their required subscriber channels and templates', async () => {
    const routed = [];
    const broker = createCommsBroker({
      adapters: createDefaultAdapters({
        onDeliver: (msg) => routed.push({ eventType: msg.eventType, channel: msg.channel, templateId: msg.templateId }),
      }),
    });

    broker.publishEvent({ eventType: 'ORDER_CREATED', correlationId: 'e1', recipient: 'u1', payload: {} });
    broker.publishEvent({ eventType: 'STOCK_LOW', correlationId: 'e2', recipient: 'ops', payload: {} });
    broker.publishEvent({ eventType: 'PROMO_ANNOUNCED', correlationId: 'e3', recipient: 'u1', payload: {} });
    broker.publishEvent({ eventType: 'NEWSLETTER_SUBSCRIBED', correlationId: 'e4', recipient: 'u1', payload: {} });
    broker.publishEvent({ eventType: 'PAYMENT_FAILED', correlationId: 'e5', recipient: 'u1', payload: {} });
    broker.publishEvent({ eventType: 'API_DEGRADED', correlationId: 'e6', recipient: 'ops', payload: {} });

    await broker.drainQueue();

    const byEvt = (type) => routed.filter((r) => r.eventType === type).map((r) => r.channel).sort();
    expect(byEvt('ORDER_CREATED')).toEqual(['EMAIL', 'IN_APP', 'WHATSAPP']);
    expect(byEvt('STOCK_LOW')).toEqual(['ADMIN_ALERT', 'WEBHOOK']);
    expect(byEvt('PROMO_ANNOUNCED')).toEqual(['EMAIL', 'IN_APP']);
    expect(byEvt('NEWSLETTER_SUBSCRIBED')).toEqual(['EMAIL']);
    expect(byEvt('PAYMENT_FAILED')).toEqual(['ADMIN_ALERT', 'EMAIL', 'IN_APP']);
    expect(byEvt('API_DEGRADED')).toEqual(['ADMIN_ALERT']);
  });

  it('chaos: applies exponential backoff with full jitter on transient drops and recovers cleanly', async () => {
    expect(computeBackoffMs(0, { baseMs: 100, maxBackoffMs: 1000, jitterMs: 50, rng: () => 0.5 })).toBe(125);
    expect(computeBackoffMs(2, { baseMs: 100, maxBackoffMs: 1000, jitterMs: 50, rng: () => 1.0 })).toBe(450);
    expect(computeBackoffMs(5, { baseMs: 100, maxBackoffMs: 1000, jitterMs: 50, rng: () => 0 })).toBe(1000);

    let attempts = 0;
    const broker = createCommsBroker({
      maxRetries: 3,
      backoffConfig: { baseMs: 100, maxBackoffMs: 1000, jitterMs: 50 },
      rng: () => 0.4,
      adapters: {
        ...createDefaultAdapters(),
        SMS: async () => {
          attempts += 1;
          if (attempts < 3) throw new Error('503 Upstream SMS unavailable');
          return { delivered: true };
        },
      },
    });

    broker.dispatchMessage({
      correlationId: 'sms_flaky_1',
      channel: 'SMS',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: '+254712345678',
      payload: { text: 'Order confirmed' },
    });

    await broker.drainQueue();
    expect(attempts).toBe(3);
    expect(broker.getRetryHistory()).toHaveLength(2);
    expect(broker.getRetryHistory()[0].backoffMs).toBe(120); // 100*2^0 + 0.4*50
    expect(broker.getRetryHistory()[1].backoffMs).toBe(220); // 100*2^1 + 0.4*50
    expect(broker.getDlq()).toHaveLength(0);
    expect(broker.getDelivered()).toHaveLength(1);
  });

  it('chaos: moves exhausted messages to DLQ, fires instant P0 ADMIN_ALERT, and supports operator replay', async () => {
    let emailDown = true;
    const adminAlerts = [];
    const broker = createCommsBroker({
      maxRetries: 3,
      adapters: {
        ...createDefaultAdapters({
          onDeliver: (msg) => {
            if (msg.channel === 'ADMIN_ALERT') adminAlerts.push(msg);
          },
        }),
        EMAIL: async () => {
          if (emailDown) throw new Error('SMTP connection reset');
          return { delivered: true };
        },
      },
    });

    const dispatched = broker.dispatchMessage({
      correlationId: 'email_dead_1',
      channel: 'EMAIL',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: 'babe@dollhouse.ke',
      payload: { orderId: 'ord_dead' },
    });

    await broker.drainQueue();
    expect(broker.getDlq()).toHaveLength(1);
    expect(broker.getDlq()[0].messageId).toBe(dispatched.message.messageId);
    expect(adminAlerts).toHaveLength(1);
    expect(adminAlerts[0].priority).toBe('P0_CRITICAL');

    // Recover adapter and replay from DLQ
    emailDown = false;
    const replayed = await broker.replayDlq(dispatched.message.messageId);
    expect(replayed.replayed).toBe(1);
    expect(broker.getDlq()).toHaveLength(0);
    expect(broker.getDelivered().some((m) => m.correlationId === 'email_dead_1')).toBe(true);
  });

  it('chaos: opens circuit breaker after 5 failures/30s, falls back WHATSAPP -> EMAIL, and closes after cooldown probe', async () => {
    let now = 1_700_000_000_000;
    let waDown = true;
    const waCalls = vi.fn(async () => {
      if (waDown) throw new Error('WhatsApp 502 Bad Gateway');
      return { delivered: true };
    });
    const emailCalls = vi.fn(async () => ({ delivered: true }));

    const broker = createCommsBroker({
      nowFn: () => now,
      maxRetries: 0,
      circuitConfig: { failureThreshold: 5, windowMs: 30_000, cooldownMs: 30_000 },
      adapters: {
        ...createDefaultAdapters(),
        WHATSAPP: waCalls,
        EMAIL: emailCalls,
      },
    });

    for (let i = 1; i <= 5; i++) {
      broker.dispatchMessage({
        correlationId: `wa_fail_${i}`,
        channel: 'WHATSAPP',
        eventType: 'ORDER_CREATED',
        priority: 'P1_TRANSACTIONAL',
        recipient: '+254712345678',
        payload: {},
      });
      await broker.drainQueue();
    }

    expect(broker.getCircuitState('WHATSAPP')).toBe('OPEN');
    expect(waCalls).toHaveBeenCalledTimes(5);

    // Next WHATSAPP message bypasses broken adapter and falls back to EMAIL!
    broker.dispatchMessage({
      correlationId: 'wa_fallback_1',
      channel: 'WHATSAPP',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: '+254712345678',
      payload: {},
    });
    await broker.drainQueue();
    expect(waCalls).toHaveBeenCalledTimes(5); // NOT called while OPEN
    expect(emailCalls).toHaveBeenCalledTimes(1); // Fallback delivered!

    // Advance past 30s cooldown -> HALF_OPEN probe succeeds -> CLOSED
    now += 31_000;
    waDown = false;
    broker.dispatchMessage({
      correlationId: 'wa_recover_1',
      channel: 'WHATSAPP',
      eventType: 'ORDER_CREATED',
      priority: 'P1_TRANSACTIONAL',
      recipient: '+254712345678',
      payload: {},
    });
    await broker.drainQueue();
    expect(broker.getCircuitState('WHATSAPP')).toBe('CLOSED');
    expect(waCalls).toHaveBeenCalledTimes(6);
  });

  it('signs outbound WEBHOOK payloads with HMAC-SHA256 and integrates DLQ admin endpoints with RBAC in live server', async () => {
    const secret = 'whsec_comms_test';
    let capturedHeader = null;
    let capturedBody = null;
    const broker = createCommsBroker({
      webhookSecret: secret,
      adapters: createDefaultAdapters({
        webhookSecret: secret,
        onDeliver: (msg, meta) => {
          if (msg.channel === 'WEBHOOK') {
            capturedHeader = meta.headers['X-Dollhouse-Signature'];
            capturedBody = meta.body;
          }
        },
      }),
    });

    broker.dispatchMessage({
      correlationId: 'wh_1',
      channel: 'WEBHOOK',
      eventType: 'STOCK_LOW',
      priority: 'P0_CRITICAL',
      recipient: 'https://ops.example/hook',
      payload: { sku: 'FTW-001', stockQty: 3 },
    });
    await broker.drainQueue();
    expect(verifyOutboundWebhook(capturedBody, capturedHeader, secret)).toBe(true);
    expect(verifyOutboundWebhook(capturedBody, 't=1,v1=bad', secret)).toBe(false);

    // Live server integration: checkout + newsletter persist message_notifications & RBAC protects DLQ
    const app = createAppServer({ dbPath: ':memory:', serveStatic: false });
    const { url } = await app.listen(0);
    try {
      const nl = await fetch(`${url}/api/v1/newsletter/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'comms@dollhouse.ke' }),
      });
      expect(nl.status).toBe(201);

      const notifCount = app.db.prepare('SELECT COUNT(*) AS c FROM message_notifications').get().c;
      expect(notifCount).toBeGreaterThanOrEqual(1);

      // Unauthenticated DLQ endpoint -> 401
      const unauthDlq = await fetch(`${url}/api/v1/admin/comms/dlq`);
      expect(unauthDlq.status).toBe(401);
    } finally {
      await app.close();
    }
  });
});
