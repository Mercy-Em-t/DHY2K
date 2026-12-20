import { sanitizeEmail, sanitizeFullName, sanitizePassword } from '../utils/sanitize.js';

export function createAuthFsmState(overrides = {}) {
  return {
    tab: 'login',
    status: 'idle', // idle | submitting | authenticated | error
    fieldErrors: {},
    formError: '',
    firstInvalidField: null,
    confirmDeleteOpen: false,
    showLoginPw: false,
    showRegPw: false,
    ...overrides,
  };
}

export function transitionAuthFsm(state, event) {
  if (!state || !event) return { state, effects: [] };

  switch (event.type) {
    case 'SWITCH_TAB': {
      if (state.status === 'submitting') return { state, effects: [] };
      const nextTab = event.tab === 'register' ? 'register' : 'login';
      return {
        state: {
          ...state,
          tab: nextTab,
          status: state.status === 'authenticated' ? 'authenticated' : 'idle',
          fieldErrors: {},
          formError: '',
          firstInvalidField: null,
          showLoginPw: false,
          showRegPw: false,
        },
        effects: [{ type: 'CLEAR_PASSWORDS' }],
      };
    }

    case 'TOGGLE_PW_VISIBILITY': {
      if (event.field === 'register') {
        return { state: { ...state, showRegPw: !state.showRegPw }, effects: [] };
      }
      return { state: { ...state, showLoginPw: !state.showLoginPw }, effects: [] };
    }

    case 'SUBMIT_LOGIN': {
      if (state.status === 'submitting') return { state, effects: [] };
      const emailRes = sanitizeEmail(event.email);
      const pwRes = sanitizePassword(event.password, { isRegister: false });
      const fieldErrors = {};
      if (!emailRes.valid) fieldErrors.loginEmail = emailRes.error;
      if (!pwRes.valid) fieldErrors.loginPassword = pwRes.error;
      const firstInvalidField = fieldErrors.loginEmail
        ? 'loginEmail'
        : fieldErrors.loginPassword
        ? 'loginPassword'
        : null;
      if (firstInvalidField) {
        return {
          state: {
            ...state,
            status: 'error',
            fieldErrors,
            formError: '',
            firstInvalidField,
          },
          effects: [{ type: 'FOCUS_FIELD', field: firstInvalidField }],
        };
      }
      return {
        state: {
          ...state,
          status: 'submitting',
          fieldErrors: {},
          formError: '',
          firstInvalidField: null,
        },
        effects: [{ type: 'CALL_LOGIN', email: emailRes.value, password: pwRes.value }],
      };
    }

    case 'SUBMIT_REGISTER': {
      if (state.status === 'submitting') return { state, effects: [] };
      const nameRes = sanitizeFullName(event.fullName);
      const emailRes = sanitizeEmail(event.email);
      const pwRes = sanitizePassword(event.password, { isRegister: true });
      const fieldErrors = {};
      if (!nameRes.valid) fieldErrors.regName = nameRes.error;
      if (!emailRes.valid) fieldErrors.regEmail = emailRes.error;
      if (!pwRes.valid) fieldErrors.regPassword = pwRes.error;
      const firstInvalidField = fieldErrors.regName
        ? 'regName'
        : fieldErrors.regEmail
        ? 'regEmail'
        : fieldErrors.regPassword
        ? 'regPassword'
        : null;
      if (firstInvalidField) {
        return {
          state: {
            ...state,
            status: 'error',
            fieldErrors,
            formError: '',
            firstInvalidField,
          },
          effects: [{ type: 'FOCUS_FIELD', field: firstInvalidField }],
        };
      }
      return {
        state: {
          ...state,
          status: 'submitting',
          fieldErrors: {},
          formError: '',
          firstInvalidField: null,
        },
        effects: [{ type: 'CALL_REGISTER', fullName: nameRes.value, email: emailRes.value, password: pwRes.value }],
      };
    }

    case 'AUTH_SUCCESS':
      return {
        state: {
          ...state,
          status: 'authenticated',
          fieldErrors: {},
          formError: '',
          firstInvalidField: null,
          confirmDeleteOpen: false,
          showLoginPw: false,
          showRegPw: false,
        },
        effects: [{ type: 'CLEAR_PASSWORDS' }],
      };

    case 'AUTH_FAIL':
      return {
        state: {
          ...state,
          status: 'error',
          formError: event.error || 'Authentication failed.',
          fieldErrors: event.fieldErrors || {},
          firstInvalidField: null,
        },
        effects: [{ type: 'CLEAR_PASSWORDS' }],
      };

    case 'LOGOUT':
      return {
        state: createAuthFsmState({ tab: 'login' }),
        effects: [{ type: 'CLEAR_PASSWORDS' }],
      };

    case 'REQUEST_DELETE':
      if (state.status !== 'authenticated') return { state, effects: [] };
      return {
        state: { ...state, confirmDeleteOpen: true, formError: '' },
        effects: [],
      };

    case 'CANCEL_DELETE':
      return {
        state: { ...state, confirmDeleteOpen: false },
        effects: [],
      };

    case 'CONFIRM_DELETE_START':
      if (state.status === 'submitting' || !state.confirmDeleteOpen) {
        return { state, effects: [] };
      }
      return {
        state: { ...state, status: 'submitting', formError: '' },
        effects: [{ type: 'CALL_SOFT_DELETE' }],
      };

    case 'DELETE_SUCCESS':
      return {
        state: createAuthFsmState({ tab: 'login' }),
        effects: [{ type: 'CLEAR_PASSWORDS' }],
      };

    case 'CLOSE_MODAL':
      return {
        state: {
          ...state,
          status: state.status === 'authenticated' ? 'authenticated' : 'idle',
          fieldErrors: {},
          formError: '',
          firstInvalidField: null,
          confirmDeleteOpen: false,
          showLoginPw: false,
          showRegPw: false,
        },
        effects: [{ type: 'CLEAR_PASSWORDS' }],
      };

    default:
      return { state, effects: [] };
  }
}
