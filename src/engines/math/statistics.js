export function mean(values = []) {
  if (!values.length) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

export function stdDev(values = []) {
  if (values.length < 2) return 0;
  const mu = mean(values);
  let sumSq = 0;
  for (const v of values) {
    const d = v - mu;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (values.length - 1));
}

// Abramowitz & Stegun approximation for standard normal CDF Phi(z)
export function normalCdf(z) {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

export function twoTailedNormalPValue(zScore) {
  if (!Number.isFinite(zScore)) return 1;
  return Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(zScore)))));
}

export function computeReorderPoint(salesHistory = [], leadTimeDays = 1, zScore = 1.65) {
  const mu = mean(salesHistory);
  const sigma = stdDev(salesHistory);
  const safeLead = Math.max(0, leadTimeDays);
  const safetyStock = zScore * sigma * Math.sqrt(safeLead);
  const reorderPoint = Math.ceil(mu * safeLead + safetyStock);
  return {
    meanDaily: mu,
    stdDaily: sigma,
    safetyStock,
    reorderPoint,
  };
}

export function evaluateABTest(controlConversions, controlTotal, variantConversions, variantTotal) {
  if (!controlTotal || !variantTotal || controlTotal <= 0 || variantTotal <= 0) {
    return { lift: 0, zScore: 0, pValue: 1, significant: false };
  }
  const p1 = controlConversions / controlTotal;
  const p2 = variantConversions / variantTotal;
  const pPool = (controlConversions + variantConversions) / (controlTotal + variantTotal);
  const se = Math.sqrt(pPool * (1 - pPool) * (1 / controlTotal + 1 / variantTotal));
  if (se === 0) {
    return { lift: p2 - p1, zScore: 0, pValue: 1, significant: false };
  }
  const zScore = (p2 - p1) / se;
  const pValue = twoTailedNormalPValue(zScore);
  return {
    lift: p2 - p1,
    zScore,
    pValue,
    significant: pValue < 0.05,
  };
}

export function recommendCompanionItems(targetItemId, orders = [], topK = 3) {
  let countA = 0;
  const coCounts = new Map();

  for (const orderItems of orders) {
    const unique = new Set(orderItems);
    if (!unique.has(targetItemId)) continue;
    countA += 1;
    for (const itemId of unique) {
      if (itemId === targetItemId) continue;
      coCounts.set(itemId, (coCounts.get(itemId) || 0) + 1);
    }
  }

  const denom = Math.max(countA, 1);
  const ranked = [...coCounts.entries()].map(([itemId, countAB]) => ({
    itemId,
    count: countAB,
    probability: countAB / denom,
  }));
  ranked.sort((a, b) => b.probability - a.probability || a.itemId.localeCompare(b.itemId));
  return ranked.slice(0, topK);
}

export function detectValueAnomaly(currentMetric, historicalMetrics = [], threshold = 3.0) {
  const mu = mean(historicalMetrics);
  const sigma = stdDev(historicalMetrics);
  if (sigma === 0) {
    return { isAnomaly: false, zScore: 0 };
  }
  const zScore = (currentMetric - mu) / sigma;
  return {
    isAnomaly: Math.abs(zScore) > threshold,
    zScore,
    baselineMean: mu,
    baselineStd: sigma,
  };
}
