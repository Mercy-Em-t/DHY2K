import { normalizeTrackIndex } from '../utils/sanitize.js';

export function createPlayerState({
  status = 'paused',
  trackIndex = 1,
  trackCount = 8,
  progressPct = 0,
} = {}) {
  const safeCount = Number.isInteger(trackCount) && trackCount > 0 ? trackCount : 8;
  return {
    status,
    trackIndex: normalizeTrackIndex(trackIndex, safeCount),
    trackCount: safeCount,
    progressPct,
  };
}

export function transitionPlayer(state, event) {
  if (!state || !event) return { state, effects: [] };
  const len = state.trackCount;

  if (event.type === 'SELECT_TRACK') {
    const nextIdx = normalizeTrackIndex(event.trackIndex, len);
    if (state.status === 'error' || event.asyncLoad) {
      return {
        state: { ...state, status: 'loading', trackIndex: nextIdx, progressPct: 0 },
        effects: [{ type: 'LOAD_TRACK', trackIndex: nextIdx }],
      };
    }
    return {
      state: { ...state, status: 'playing', trackIndex: nextIdx, progressPct: 0 },
      effects: [{ type: 'START_PROGRESS' }],
    };
  }

  if (event.type === 'NEXT_TRACK') {
    const nextIdx = normalizeTrackIndex(state.trackIndex + 1, len);
    return {
      state: { ...state, trackIndex: nextIdx, progressPct: 0 },
      effects: state.status === 'playing' ? [{ type: 'START_PROGRESS' }] : [],
    };
  }

  if (event.type === 'PREV_TRACK') {
    const prevIdx = normalizeTrackIndex(state.trackIndex - 1, len);
    return {
      state: { ...state, trackIndex: prevIdx, progressPct: 0 },
      effects: state.status === 'playing' ? [{ type: 'START_PROGRESS' }] : [],
    };
  }

  switch (state.status) {
    case 'paused':
      if (event.type === 'CLICK') {
        if (event.asyncLoad) {
          return {
            state: { ...state, status: 'loading' },
            effects: [{ type: 'LOAD_TRACK', trackIndex: state.trackIndex }],
          };
        }
        return {
          state: { ...state, status: 'playing' },
          effects: [{ type: 'START_PROGRESS' }],
        };
      }
      return { state, effects: [] };

    case 'loading':
      if (event.type === 'AUDIO_READY') {
        return {
          state: { ...state, status: 'playing' },
          effects: [{ type: 'START_PROGRESS' }],
        };
      }
      if (event.type === 'AUDIO_ERROR') {
        return {
          state: { ...state, status: 'error' },
          effects: [{ type: 'STOP_PROGRESS' }],
        };
      }
      return { state, effects: [] };

    case 'playing':
      if (event.type === 'CLICK') {
        return {
          state: { ...state, status: 'paused' },
          effects: [{ type: 'STOP_PROGRESS' }],
        };
      }
      if (event.type === 'TRACK_END') {
        const nextIdx = normalizeTrackIndex(state.trackIndex + 1, len);
        return {
          state: { ...state, status: 'playing', trackIndex: nextIdx, progressPct: 0 },
          effects: [{ type: 'START_PROGRESS' }],
        };
      }
      if (event.type === 'TICK') {
        const step = typeof event.step === 'number' ? event.step : 2;
        return {
          state: { ...state, progressPct: (state.progressPct + step) % 100 },
          effects: [],
        };
      }
      return { state, effects: [] };

    case 'error':
      if (event.type === 'CLICK') {
        return {
          state: { ...state, status: 'loading' },
          effects: [{ type: 'LOAD_TRACK', trackIndex: state.trackIndex }],
        };
      }
      return { state, effects: [] };

    default:
      return { state, effects: [] };
  }
}

export function getPlayerButtonView(state) {
  switch (state.status) {
    case 'playing':
      return {
        icon: '⏸',
        label: 'playing',
        ariaPressed: 'true',
        ariaBusy: 'false',
        ariaLabel: 'Pause audio',
      };
    case 'loading':
      return {
        icon: '⋯',
        label: 'loading',
        ariaPressed: 'false',
        ariaBusy: 'true',
        ariaLabel: 'Loading audio',
      };
    case 'error':
      return {
        icon: '!',
        label: 'unavailable',
        ariaPressed: 'false',
        ariaBusy: 'false',
        ariaLabel: 'Retry audio',
      };
    case 'paused':
    default:
      return {
        icon: '▶',
        label: 'paused',
        ariaPressed: 'false',
        ariaBusy: 'false',
        ariaLabel: 'Play audio',
      };
  }
}
