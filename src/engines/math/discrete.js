export class IllegalStateTransitionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IllegalStateTransitionError';
  }
}

export function isPromoEligible(cart, promoRule) {
  if (!cart || !promoRule || !promoRule.isActive) return false;
  const items = Array.isArray(cart.items) ? cart.items : [];
  const categorySet = new Set(items.map((i) => (i.category || '').toLowerCase()));
  const skuSet = new Set(items.map((i) => i.sku || i.id));

  const meetsMin = (cart.subtotalCents || 0) >= (promoRule.minSubtotalCents || 0);
  const required = Array.isArray(promoRule.requiredCategories) ? promoRule.requiredCategories : [];
  const meetsCat = required.length === 0 || required.some((cat) => categorySet.has(cat.toLowerCase()));
  const excluded = Array.isArray(promoRule.excludedSkus) ? promoRule.excludedSkus : [];
  const notExcluded = excluded.every((sku) => !skuSet.has(sku));

  return meetsMin && meetsCat && notExcluded && Boolean(promoRule.isActive);
}

export function evaluateFsmTransition(currentState, event, guards = {}, transitionTable = []) {
  const match = transitionTable.find((t) => t.from === currentState && t.event === event);
  if (!match) {
    throw new IllegalStateTransitionError(`Transition undefined for state "${currentState}" and event "${event}"`);
  }
  if (typeof match.guardFunction === 'function' && !match.guardFunction(guards)) {
    return currentState;
  }
  return match.targetState;
}

export function findRelatedOutfitsBFS(outfitGraph = {}, rootItemId, maxHops = 2) {
  const visited = new Set([rootItemId]);
  const queue = [{ id: rootItemId, depth: 0 }];
  const results = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.depth >= maxHops) continue;
    const neighbors = outfitGraph[current.id] || [];
    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        results.push({ id: neighbor, distance: current.depth + 1 });
        queue.push({ id: neighbor, depth: current.depth + 1 });
      }
    }
  }

  return results;
}

export function packItemsFirstFitDecreasing(items = [], boxVolumeLimit = 10) {
  const sorted = [...items].sort((a, b) => b.volume - a.volume);
  const boxes = [];

  for (const item of sorted) {
    let placed = false;
    for (const box of boxes) {
      if (box.currentVolume + item.volume <= boxVolumeLimit) {
        box.items.push(item);
        box.currentVolume += item.volume;
        placed = true;
        break;
      }
    }
    if (!placed) {
      boxes.push({ items: [item], currentVolume: item.volume });
    }
  }

  return boxes;
}
