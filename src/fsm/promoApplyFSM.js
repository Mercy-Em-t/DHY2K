import { stripInvisibleChars } from '../utils/sanitize.js';

export function createPromoApplyState() {
  return {
    status: 'idle',
    inputValue: '',
    appliedCode: null,
    discountRate: 0,
    error: null,
  };
}

export function transitionPromoApply(state, event) {
  if (!state || !event) return { state, effects: [] };

  if (event.type === 'INPUT_CHANGE' && (state.status === 'idle' || state.status === 'invalid')) {
    return {
      state: { ...state, inputValue: typeof event.code === 'string' ? event.code : '', error: null },
      effects: [],
    };
  }

  switch (state.status) {
    case 'idle':
    case 'invalid':
      if (event.type === 'CLICK' || event.type === 'ENTER') {
        const raw = typeof event.code === 'string' ? event.code : state.inputValue;
        const trimmed = stripInvisibleChars(raw).trim();
        if (!trimmed.length) {
          return {
            state: { ...state, status: 'invalid', inputValue: raw, error: 'enter a code' },
            effects: [],
          };
        }
        const normalized = trimmed.toUpperCase();
        return {
          state: { ...state, status: 'validating', inputValue: raw, error: null },
          effects: [{ type: 'VALIDATE_PROMO', code: normalized }],
        };
      }
      return { state, effects: [] };

    case 'validating':
      if (event.type === 'CLICK' || event.type === 'ENTER') {
        return { state, effects: [] }; // double-submit guard
      }
      if (event.type === 'VALID') {
        return {
          state: {
            status: 'applied',
            inputValue: event.code,
            appliedCode: event.code,
            discountRate: event.discountRate || 0,
            error: null,
          },
          effects: [],
        };
      }
      if (event.type === 'INVALID') {
        return {
          state: {
            ...state,
            status: 'invalid',
            appliedCode: null,
            discountRate: 0,
            error: event.error || 'invalid or expired code',
          },
          effects: [],
        };
      }
      return { state, effects: [] };

    case 'applied':
      if (event.type === 'REMOVE') {
        return {
          state: createPromoApplyState(),
          effects: [{ type: 'CLEAR_PROMO' }],
        };
      }
      return { state, effects: [] };

    default:
      return { state, effects: [] };
  }
}

export function getPromoApplyView(state) {
  switch (state.status) {
    case 'validating':
      return {
        label: 'checking...',
        disabled: true,
        inputReadOnly: false,
        showRemove: false,
        ariaDescribedBy: null,
      };
    case 'applied':
      return {
        label: 'applied!',
        disabled: true,
        inputReadOnly: true,
        showRemove: true,
        ariaDescribedBy: null,
      };
    case 'invalid':
      return {
        label: 'apply',
        disabled: false,
        inputReadOnly: false,
        showRemove: false,
        ariaDescribedBy: 'promo-error',
      };
    case 'idle':
    default:
      return {
        label: 'apply',
        disabled: false,
        inputReadOnly: false,
        showRemove: false,
        ariaDescribedBy: null,
      };
  }
}
