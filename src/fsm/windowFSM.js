export const VALID_WINDOW_IDS = new Set([
  'welcome',
  'quick-links',
  'cute',
  'new-message',
  'now-playing',
  'playlist',
  'new-arrivals',
  'community',
  'blog',
  'faves',
]);

const DOM_TO_WINDOW_ID = Object.freeze({
  'win-quicklinks': 'quick-links',
  'win-cute': 'cute',
  'win-msg': 'new-message',
  'win-player': 'now-playing',
  'win-playlist': 'playlist',
  'new-arrivals': 'new-arrivals',
  'community-vibes': 'community',
  'win-blog': 'blog',
  'win-faves': 'faves',
  'welcome-banner': 'welcome',
});

export function resolveWindowId(rawId) {
  if (typeof rawId !== 'string') return null;
  if (VALID_WINDOW_IDS.has(rawId)) return rawId;
  return DOM_TO_WINDOW_ID[rawId] || null;
}

export function createWindowManagerState() {
  const windows = {};
  for (const id of VALID_WINDOW_IDS) {
    windows[id] = 'open';
  }
  return {
    windows,
    focusedWindowId: 'welcome',
  };
}

export function transitionWindow(state, event) {
  if (!state || !event) return { state, effects: [] };

  if (event.type === 'RESTORE_ALL') {
    const windows = {};
    for (const id of VALID_WINDOW_IDS) {
      windows[id] = 'open';
    }
    return {
      state: { ...state, windows },
      effects: [{ type: 'FOCUS_WINDOW', windowId: state.focusedWindowId }],
    };
  }

  const windowId = resolveWindowId(event.windowId);
  if (!windowId) {
    return { state, effects: [] }; // benign no-op per T4
  }

  const current = state.windows[windowId] || 'open';

  if (event.type === 'CLICK_MINIMIZE' && current === 'open') {
    return {
      state: {
        ...state,
        windows: { ...state.windows, [windowId]: 'minimized' },
      },
      effects: [],
    };
  }

  if (event.type === 'CLICK_TASKBAR' && (current === 'minimized' || current === 'open')) {
    return {
      state: {
        ...state,
        windows: { ...state.windows, [windowId]: 'open' },
        focusedWindowId: windowId,
      },
      effects: [{ type: 'FOCUS_WINDOW', windowId }],
    };
  }

  if (event.type === 'CLICK_CLOSE' && (current === 'open' || current === 'minimized')) {
    return {
      state: {
        ...state,
        windows: { ...state.windows, [windowId]: 'closed' },
      },
      effects: [{ type: 'TOAST', message: 'Window closed. Click "start" to restore!' }],
    };
  }

  if (event.type === 'REOPEN_FROM_MENU' && (current === 'closed' || current === 'minimized')) {
    return {
      state: {
        ...state,
        windows: { ...state.windows, [windowId]: 'open' },
        focusedWindowId: windowId,
      },
      effects: [{ type: 'FOCUS_WINDOW', windowId }],
    };
  }

  return { state, effects: [] };
}

export function getWindowView(state, rawWindowId) {
  const windowId = resolveWindowId(rawWindowId);
  if (!windowId) {
    return { status: 'closed', ariaHidden: 'true', taskbarAriaPressed: 'false' };
  }
  const status = state.windows[windowId] || 'open';
  const isOpen = status === 'open';
  return {
    status,
    ariaHidden: isOpen ? 'false' : 'true',
    taskbarAriaPressed: isOpen ? 'true' : 'false',
  };
}
