import { sanitizeEmail } from '../utils/sanitize.js';

export function createNewsletterState() {
  return {
    status: 'idle',
    email: '',
    message: null,
    error: null,
  };
}

export function transitionNewsletter(state, event) {
  if (!state || !event) return { state, effects: [] };

  switch (state.status) {
    case 'idle':
    case 'error':
      if (event.type === 'INPUT_CHANGE') {
        return {
          state: { ...state, status: 'idle', email: typeof event.email === 'string' ? event.email : '', error: null },
          effects: [],
        };
      }
      if (event.type === 'SUBMIT') {
        const raw = typeof event.email === 'string' ? event.email : state.email;
        const check = sanitizeEmail(raw);
        if (!check.valid) {
          return {
            state: {
              ...state,
              status: 'error',
              email: raw,
              message: null,
              error: check.error,
            },
            effects: [],
          };
        }
        return {
          state: {
            ...state,
            status: 'submitting',
            email: check.value,
            message: null,
            error: null,
          },
          effects: [{ type: 'SUBSCRIBE_EMAIL', email: check.value }],
        };
      }
      return { state, effects: [] };

    case 'submitting':
      if (event.type === 'SUBMIT') {
        return { state, effects: [] }; // double-submit guard
      }
      if (event.type === 'SUCCESS') {
        return {
          state: {
            status: 'subscribed',
            email: '',
            message: 'welcome 2 the club!',
            error: null,
          },
          effects: [],
        };
      }
      if (event.type === 'FAIL') {
        return {
          state: {
            ...state,
            status: 'error',
            message: null,
            error: event.error || 'could not subscribe right now',
          },
          effects: [],
        };
      }
      return { state, effects: [] };

    case 'subscribed':
      if (event.type === 'INPUT_CHANGE') {
        return {
          state: {
            status: 'idle',
            email: typeof event.email === 'string' ? event.email : '',
            message: null,
            error: null,
          },
          effects: [],
        };
      }
      return { state, effects: [] };

    default:
      return { state, effects: [] };
  }
}

export function getNewsletterView(state) {
  switch (state.status) {
    case 'submitting':
      return { label: '...', disabled: true, ariaBusy: 'true' };
    case 'subscribed':
      return { label: 'joined!', disabled: true, ariaBusy: 'false' };
    case 'error':
    case 'idle':
    default:
      return { label: 'go!', disabled: false, ariaBusy: 'false' };
  }
}
