import crypto from 'node:crypto';
import { resolveCurrency } from '../../utils/currency.js';

export function computeCoreKpis({
  completedOrders = 0,
  uniqueSessions = 0,
  totalNetSalesCents = 0,
  cartsCreated = 0,
  ordersWithPromo = 0,
  oosSkus = 0,
  totalActiveSkus = 0,
  deliveredMessages = 0,
  dispatchedMessages = 0,
} = {}) {
  const conversionRate = uniqueSessions > 0 ? completedOrders / uniqueSessions : 0;
  const aovCents = completedOrders > 0 ? Math.round(totalNetSalesCents / completedOrders) : 0;
  const cartAbandonmentRate = cartsCreated > 0 ? Math.max(0, 1 - completedOrders / cartsCreated) : 0;
  const promoRedemptionRate = completedOrders > 0 ? ordersWithPromo / completedOrders : 0;
  const stockoutRate = totalActiveSkus > 0 ? oosSkus / totalActiveSkus : 0;
  const deliverySuccessRate = dispatchedMessages > 0 ? deliveredMessages / dispatchedMessages : 0;

  return {
    conversionRate,
    aovCents,
    cartAbandonmentRate,
    promoRedemptionRate,
    stockoutRate,
    deliverySuccessRate,
  };
}

export function recordAnalyticsEvent(
  db,
  { sessionId, userId = null, eventName, entityType = null, entityId = null, metadata = {} }
) {
  const eventId = `ev_${crypto.randomBytes(6).toString('hex')}`;
  db.prepare(
    `INSERT INTO analytics_events (event_id, session_id, user_id, event_name, entity_type, entity_id, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(eventId, sessionId, userId, eventName, entityType, entityId, JSON.stringify(metadata));
  return eventId;
}

export function buildMisSnapshotFromDb(db, { currency = 'KES' } = {}) {
  const cur = resolveCurrency(currency);

  const uniqueSessions = db.prepare('SELECT COUNT(DISTINCT session_id) AS c FROM analytics_events').get().c;
  const totalOrdersRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(total_cents - total_refunded_cents), 0) AS net_sales_cents,
              COALESCE(SUM(CASE WHEN promo_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS promo_orders
       FROM orders
       WHERE currency = ? AND status != 'cancelled'`
    )
    .get(cur);
  const cartsCreated = db.prepare('SELECT COUNT(*) AS c FROM carts WHERE currency = ?').get(cur).c;
  const skuStats = db
    .prepare(
      `SELECT COUNT(*) AS active_skus,
              COALESCE(SUM(CASE WHEN stock_qty = 0 THEN 1 ELSE 0 END), 0) AS oos_skus
       FROM products
       WHERE is_active = 1 AND deleted_at IS NULL`
    )
    .get();
  const msgStats = db
    .prepare(
      `SELECT COUNT(*) AS dispatched,
              COALESCE(SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END), 0) AS delivered
       FROM message_notifications`
    )
    .get();
  const subscriberCount = db
    .prepare("SELECT COUNT(*) AS c FROM newsletter_subscribers WHERE status = 'active'")
    .get().c;

  // MIS Tier: Revenue by category (integer cents)
  const revenueByCategory = db
    .prepare(
      `SELECT c.slug AS category,
              COALESCE(SUM(oi.unit_price_cents_snapshot * oi.quantity), 0) AS revenue_cents,
              COALESCE(SUM(oi.quantity), 0) AS units_sold
       FROM order_items oi
       JOIN orders o ON o.order_id = oi.order_id
       JOIN products p ON p.product_id = oi.product_id
       JOIN categories c ON c.category_id = p.category_id
       WHERE o.currency = ? AND o.status != 'cancelled'
       GROUP BY c.slug
       ORDER BY revenue_cents DESC`
    )
    .all(cur)
    .map((r) => ({
      category: r.category,
      revenueCents: r.revenue_cents,
      unitsSold: r.units_sold,
    }));

  const lowStockSkus = db
    .prepare(
      `SELECT sku, title, stock_qty
       FROM products
       WHERE is_active = 1 AND deleted_at IS NULL AND stock_qty <= 5
       ORDER BY stock_qty ASC`
    )
    .all();

  const dss = computeCoreKpis({
    completedOrders: totalOrdersRow.cnt,
    uniqueSessions,
    totalNetSalesCents: totalOrdersRow.net_sales_cents,
    cartsCreated,
    ordersWithPromo: totalOrdersRow.promo_orders,
    oosSkus: skuStats.oos_skus,
    totalActiveSkus: skuStats.active_skus,
    deliveredMessages: msgStats.delivered,
    dispatchedMessages: msgStats.dispatched,
  });

  return {
    currency: cur,
    tps: {
      uniqueSessions,
      completedOrders: totalOrdersRow.cnt,
      totalNetSalesCents: totalOrdersRow.net_sales_cents,
      cartsCreated,
      dispatchedMessages: msgStats.dispatched,
      deliveredMessages: msgStats.delivered,
    },
    mis: {
      revenueByCategory,
      lowStockSkus,
      activeSubscribers: subscriberCount,
    },
    dss,
  };
}
