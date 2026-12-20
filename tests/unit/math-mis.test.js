// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  computeReorderPoint,
  evaluateABTest,
  recommendCompanionItems,
  detectValueAnomaly,
  IllegalStateTransitionError,
  isPromoEligible,
  evaluateFsmTransition,
  findRelatedOutfitsBFS,
  packItemsFirstFitDecreasing,
  findOptimalPrice,
  trendingScore,
  easeInOutCubic,
} from '../../src/engines/math/index.js';
import { computeCoreKpis } from '../../src/engines/mis/index.js';
import { createAppServer } from '../../server/app.js';

describe('Phase 6 — Mathematical, Analytical & MIS Layer (Docs 01 & 05)', () => {
  describe('1. Probability & Statistics', () => {
    it('computes safety stock and reorder point accurately', () => {
      const res = computeReorderPoint([10, 12, 8, 10, 10], 4, 1.65);
      expect(res.meanDaily).toBeCloseTo(10, 6);
      expect(res.safetyStock).toBeGreaterThan(0);
      expect(res.reorderPoint).toBe(Math.ceil(res.meanDaily * 4 + res.safetyStock));
    });

    it('evaluates A/B test significance via two-proportion z-test with zero-input guard', () => {
      const sig = evaluateABTest(50, 1000, 95, 1000);
      expect(sig.lift).toBeCloseTo(0.045, 6);
      expect(sig.zScore).toBeGreaterThan(3.5);
      expect(sig.pValue).toBeLessThan(0.001);
      expect(sig.significant).toBe(true);

      const insig = evaluateABTest(50, 1000, 52, 1000);
      expect(insig.significant).toBe(false);

      const zero = evaluateABTest(0, 0, 0, 0);
      expect(Number.isNaN(zero.zScore)).toBe(false);
      expect(zero.significant).toBe(false);
    });

    it('recommends companion items by conditional co-occurrence P(B|A)', () => {
      const orders = [
        ['starlet-bag', 'angel-charm-necklace', 'lip-gloss'],
        ['starlet-bag', 'angel-charm-necklace'],
        ['starlet-bag', 'bubble-platform'],
        ['pixel-baby-tee', 'cloud-velour-zip-hoodie'],
      ];
      const recs = recommendCompanionItems('starlet-bag', orders, 2);
      expect(recs).toHaveLength(2);
      expect(recs[0].itemId).toBe('angel-charm-necklace');
      expect(recs[0].probability).toBeCloseTo(2 / 3, 6);
      expect(recs[1].probability).toBeCloseTo(1 / 3, 6);
    });

    it('detects anomalies using z-score threshold and guards zero variance', () => {
      const hist = [180000, 185000, 175000, 180000, 182000];
      const spike = detectValueAnomaly(500000, hist, 3.0);
      expect(spike.isAnomaly).toBe(true);
      expect(Math.abs(spike.zScore)).toBeGreaterThan(3.0);

      const normal = detectValueAnomaly(181000, hist, 3.0);
      expect(normal.isAnomaly).toBe(false);

      const flat = detectValueAnomaly(100, [100, 100, 100], 3.0);
      expect(flat).toEqual({ isAnomaly: false, zScore: 0 });
    });
  });

  describe('2. Discrete Mathematics', () => {
    it('evaluates compound boolean/set-theoretic promo eligibility rules', () => {
      const cart = {
        subtotalCents: 250000,
        items: [
          { sku: 'BAG-001', category: 'bags' },
          { sku: 'ACC-001', category: 'jewelry' },
        ],
      };
      const rule = {
        minSubtotalCents: 200000,
        requiredCategories: ['bags'],
        excludedSkus: ['GFT-001'],
        isActive: true,
      };
      expect(isPromoEligible(cart, rule)).toBe(true);
      expect(isPromoEligible({ ...cart, subtotalCents: 100000 }, rule)).toBe(false);
      expect(isPromoEligible(cart, { ...rule, requiredCategories: ['footwear'] })).toBe(false);
      expect(isPromoEligible({ ...cart, items: [{ sku: 'GFT-001', category: 'bags' }] }, rule)).toBe(false);
      expect(isPromoEligible(cart, { ...rule, isActive: false })).toBe(false);
    });

    it('enforces FSM transition guards and throws IllegalStateTransitionError on undefined moves', () => {
      const table = [
        { from: 'idle', event: 'CLICK', targetState: 'adding', guardFunction: (g) => g.inStock },
        { from: 'adding', event: 'OK', targetState: 'added', guardFunction: null },
      ];
      expect(evaluateFsmTransition('idle', 'CLICK', { inStock: true }, table)).toBe('adding');
      expect(evaluateFsmTransition('idle', 'CLICK', { inStock: false }, table)).toBe('idle');
      expect(() => evaluateFsmTransition('idle', 'BOGUS', {}, table)).toThrow(IllegalStateTransitionError);
    });

    it('discovers multi-hop outfit pairings via BFS without cycles', () => {
      const graph = {
        'starlet-bag': ['angel-charm-necklace', 'pixel-baby-tee'],
        'angel-charm-necklace': ['starlet-bag', 'butterfly-clip'],
        'pixel-baby-tee': ['starlet-bag', 'bubble-platform'],
        'butterfly-clip': ['angel-charm-necklace'],
        'bubble-platform': ['pixel-baby-tee'],
      };
      const res = findRelatedOutfitsBFS(graph, 'starlet-bag', 2);
      expect(res.filter((r) => r.distance === 1).map((r) => r.id).sort()).toEqual([
        'angel-charm-necklace',
        'pixel-baby-tee',
      ]);
      expect(res.filter((r) => r.distance === 2).map((r) => r.id).sort()).toEqual([
        'bubble-platform',
        'butterfly-clip',
      ]);
    });

    it('packs multi-item orders into minimum bins via First-Fit Decreasing', () => {
      const items = [
        { id: 'a', volume: 6 },
        { id: 'b', volume: 5 },
        { id: 'c', volume: 4 },
        { id: 'd', volume: 3 },
        { id: 'e', volume: 2 },
      ];
      const boxes = packItemsFirstFitDecreasing(items, 10);
      expect(boxes).toHaveLength(2);
      for (const box of boxes) {
        expect(box.currentVolume).toBeLessThanOrEqual(10);
      }
    });
  });

  describe('3. Calculus Engines', () => {
    it('finds profit-maximizing optimal price via marginal grid sweep', () => {
      // Linear demand q = 200 - (p/100); unit cost = 4000 ($40); peak at p* = (200 + 40)/2 * 100 = 12000 ($120)
      const demand = (pCents) => Math.max(0, 200 - pCents / 100);
      const opt = findOptimalPrice(demand, 4000, 4000, 20000, 500);
      expect(opt.bestPriceCents).toBe(12000);
      expect(opt.bestProfitCents).toBe(640000); // (12000 - 4000) * 80
    });

    it('applies exact exponential half-life decay for trending scores', () => {
      const score0 = trendingScore([{ timestamp: 100, weight: 10 }], 100, 24);
      const score24 = trendingScore([{ timestamp: 100, weight: 10 }], 124, 24);
      const score48 = trendingScore([{ timestamp: 100, weight: 10 }], 148, 24);
      expect(score0).toBeCloseTo(10, 6);
      expect(score24).toBeCloseTo(5, 6);
      expect(score48).toBeCloseTo(2.5, 6);
    });

    it('interpolates smooth cubic easing boundaries', () => {
      expect(easeInOutCubic(0, 0, 100, 1000)).toBeCloseTo(0, 6);
      expect(easeInOutCubic(500, 0, 100, 1000)).toBeCloseTo(50, 6);
      expect(easeInOutCubic(1000, 0, 100, 1000)).toBeCloseTo(100, 6);
    });
  });

  describe('4. MIS Pipeline & Live RBAC KPI Endpoint', () => {
    it('computes all 6 core MIS KPIs with exact integer-cent AOV', () => {
      const kpis = computeCoreKpis({
        completedOrders: 25,
        uniqueSessions: 500,
        totalNetSalesCents: 5000000,
        cartsCreated: 100,
        ordersWithPromo: 10,
        oosSkus: 2,
        totalActiveSkus: 12,
        deliveredMessages: 48,
        dispatchedMessages: 50,
      });
      expect(kpis.conversionRate).toBeCloseTo(0.05, 6);
      expect(kpis.aovCents).toBe(200000);
      expect(kpis.cartAbandonmentRate).toBeCloseTo(0.75, 6);
      expect(kpis.promoRedemptionRate).toBeCloseTo(0.4, 6);
      expect(kpis.stockoutRate).toBeCloseTo(2 / 12, 6);
      expect(kpis.deliverySuccessRate).toBeCloseTo(0.96, 6);
    });

    it('persists analytics events and exposes RBAC-protected GET /api/v1/admin/mis/kpis', async () => {
      const app = createAppServer({ dbPath: ':memory:', serveStatic: false });
      const { url } = await app.listen(0);
      try {
        // Log page_view analytics event
        const evRes = await fetch(`${url}/api/v1/analytics/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: 's_1', eventName: 'page_view', entityType: 'page', entityId: '/' }),
        });
        expect(evRes.status).toBe(201);

        // Unauthenticated -> 401
        const unauth = await fetch(`${url}/api/v1/admin/mis/kpis`);
        expect(unauth.status).toBe(401);

        // Register customer -> 403
        const reg = await fetch(`${url}/api/v1/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'mis@dollhouse.ke', password: 'Password!1', fullName: 'MIS User' }),
        });
        const cookie = reg.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
        const forbid = await fetch(`${url}/api/v1/admin/mis/kpis`, { headers: { Cookie: cookie } });
        expect(forbid.status).toBe(403);

        // Promote to admin -> 200 with TPS / MIS / DSS tiers
        app.db.prepare("UPDATE users SET role = 'admin' WHERE email = 'mis@dollhouse.ke'").run();
        const ok = await fetch(`${url}/api/v1/admin/mis/kpis?currency=KES`, { headers: { Cookie: cookie } });
        expect(ok.status).toBe(200);
        const body = await ok.json();
        expect(body.ok).toBe(true);
        expect(body.data.tps.uniqueSessions).toBe(1);
        expect(body.data.dss).toHaveProperty('conversionRate');
        expect(body.data.dss).toHaveProperty('aovCents');
        expect(body.data.mis).toHaveProperty('revenueByCategory');
      } finally {
        await app.close();
      }
    });
  });
});
