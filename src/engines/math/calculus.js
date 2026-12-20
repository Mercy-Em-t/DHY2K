export function findOptimalPrice(demandCurve, unitCostCents, pMinCents, pMaxCents, stepCents = 100) {
  let bestPriceCents = pMinCents;
  let bestProfitCents = -Infinity;

  for (let p = pMinCents; p <= pMaxCents; p += stepCents) {
    const q = Math.max(0, demandCurve(p));
    const profitCents = Math.round((p - unitCostCents) * q);
    if (profitCents > bestProfitCents) {
      bestProfitCents = profitCents;
      bestPriceCents = p;
    }
  }

  return { bestPriceCents, bestProfitCents };
}

export function trendingScore(events = [], nowHours = 0, halfLifeHours = 24) {
  if (!halfLifeHours || halfLifeHours <= 0) return 0;
  const lambda = Math.LN2 / halfLifeHours;
  let score = 0;
  for (const ev of events) {
    const ageHours = Math.max(0, nowHours - ev.timestamp);
    score += (ev.weight ?? 1) * Math.exp(-lambda * ageHours);
  }
  return score;
}

export function salesVelocity(salesT1, salesT2, deltaHours) {
  if (!deltaHours || deltaHours <= 0) return 0;
  return (salesT2 - salesT1) / deltaHours;
}

export function easeInOutCubic(t, start, change, duration) {
  if (!duration || duration <= 0) return start + change;
  let tNorm = t / (duration / 2);
  if (tNorm < 1) {
    return (change / 2) * tNorm * tNorm * tNorm + start;
  }
  tNorm -= 2;
  return (change / 2) * (tNorm * tNorm * tNorm + 2) + start;
}
