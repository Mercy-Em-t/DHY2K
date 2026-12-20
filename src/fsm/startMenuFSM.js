export function createStartMenuState() {
  return { status: 'closed' };
}

export function transitionStartMenu(state, event) {
  if (!state || !event) return { state, effects: [] };

  switch (state.status) {
    case 'closed':
      if (event.type === 'CLICK') {
        return { state: { status: 'open' }, effects: [] };
      }
      return { state, effects: [] };

    case 'open':
      if (event.type === 'ESCAPE') {
        return {
          state: { status: 'closed' },
          effects: [{ type: 'FOCUS_TRIGGER' }],
        };
      }
      if (event.type === 'CLICK' || event.type === 'CLICK_OUTSIDE' || event.type === 'SELECT_ITEM') {
        return { state: { status: 'closed' }, effects: [] };
      }
      return { state, effects: [] };

    default:
      return { state, effects: [] };
  }
}

export function getStartMenuView(state) {
  const isOpen = state.status === 'open';
  return {
    hidden: !isOpen,
    ariaExpanded: isOpen ? 'true' : 'false',
    ariaHasPopup: 'menu',
  };
}
