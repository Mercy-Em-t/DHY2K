export function createAddToCartState(status = 'idle') {
  return { status };
}

export function transitionAddToCart(state, event) {
  if (!state || !event) return { state, effects: [] };

  switch (state.status) {
    case 'idle':
      if (event.type === 'CLICK') {
        if (event.inStock) {
          return {
            state: { status: 'adding' },
            effects: [{ type: 'ADD_ITEM' }],
          };
        }
        return { state: { status: 'sold_out' }, effects: [] };
      }
      return { state, effects: [] };

    case 'adding':
      if (event.type === 'CLICK') {
        return { state, effects: [] }; // double-click guard
      }
      if (event.type === 'SUCCESS') {
        return {
          state: { status: 'added' },
          effects: [
            { type: 'NOTIFY', message: 'added!' },
            { type: 'SCHEDULE_RESET', delayMs: 1200 },
          ],
        };
      }
      if (event.type === 'FAIL') {
        return {
          state: { status: 'error' },
          effects: [
            { type: 'NOTIFY', message: 'try again' },
            { type: 'SCHEDULE_RESET', delayMs: 2000 },
          ],
        };
      }
      return { state, effects: [] };

    case 'added':
    case 'error':
      if (event.type === 'TIMER_EXPIRED' || event.type === 'RESET') {
        return { state: { status: 'idle' }, effects: [] };
      }
      return { state, effects: [] };

    case 'sold_out':
    default:
      return { state, effects: [] };
  }
}

export function getAddToCartView(state) {
  switch (state.status) {
    case 'adding':
      return { label: 'adding...', disabled: true, ariaBusy: true };
    case 'added':
      return { label: 'added!', disabled: true, ariaBusy: false };
    case 'sold_out':
      return { label: 'sold out', disabled: true, ariaBusy: false };
    case 'error':
      return { label: 'try again', disabled: false, ariaBusy: false };
    case 'idle':
    default:
      return { label: 'add to cart', disabled: false, ariaBusy: false };
  }
}
