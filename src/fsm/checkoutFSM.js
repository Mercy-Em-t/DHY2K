import { sanitizeKenyaPhone } from '../utils/sanitize.js';

export function createCheckoutFsmState(overrides = {}) {
  return {
    status: 'idle', // 'idle' | 'submitting_order' | 'awaiting_payment' | 'submitting_mpesa' | 'mpesa_sent' | 'submitting_stripe' | 'stripe_ready'
    order: null,
    phoneError: '',
    paymentError: '',
    paymentStatus: '',
    ...overrides,
  };
}

export function transitionCheckoutFsm(state, event) {
  const cur = state || createCheckoutFsmState();
  if (!event || !event.type) return { state: cur, effects: [] };

  switch (event.type) {
    case 'START_ORDER': {
      if (cur.status === 'submitting_order') {
        return { state: cur, effects: [] };
      }
      if (!event.itemCount || event.itemCount <= 0) {
        return {
          state: cur,
          effects: [{ type: 'TOAST', message: 'Add something cute first!' }],
        };
      }
      return {
        state: {
          ...cur,
          status: 'submitting_order',
          phoneError: '',
          paymentError: '',
          paymentStatus: '',
        },
        effects: [
          {
            type: 'CALL_CHECKOUT',
            currency: event.currency,
            shippingZone: event.shippingZone,
          },
        ],
      };
    }

    case 'ORDER_CREATED':
      return {
        state: {
          status: 'awaiting_payment',
          order: event.order || null,
          phoneError: '',
          paymentError: '',
          paymentStatus: '',
        },
        effects: [{ type: 'OPEN_MODAL' }],
      };

    case 'ORDER_FAIL':
      return {
        state: {
          ...cur,
          status: 'idle',
        },
        effects: [{ type: 'TOAST', message: event.error || 'Could not place order. Try again!' }],
      };

    case 'PHONE_INPUT':
      return {
        state: {
          ...cur,
          phoneError: '',
          paymentError: '',
        },
        effects: [],
      };

    case 'SUBMIT_MPESA': {
      if (cur.status === 'submitting_mpesa' || cur.status === 'submitting_stripe' || !cur.order) {
        return { state: cur, effects: [] };
      }
      if (cur.order.currency !== 'KES') {
        return {
          state: {
            ...cur,
            paymentError: 'M-PESA STK Push is only available for KES orders — use Stripe for USD.',
            phoneError: '',
          },
          effects: [],
        };
      }
      const check = sanitizeKenyaPhone(event.phoneE164);
      if (!check.valid) {
        return {
          state: {
            ...cur,
            phoneError: check.error,
            paymentError: '',
          },
          effects: [{ type: 'FOCUS_PHONE' }],
        };
      }
      return {
        state: {
          ...cur,
          status: 'submitting_mpesa',
          phoneError: '',
          paymentError: '',
          paymentStatus: '',
        },
        effects: [
          {
            type: 'CALL_MPESA',
            orderId: cur.order.orderId,
            phoneE164: check.value,
            amountCents: cur.order.totalCents,
          },
        ],
      };
    }

    case 'MPESA_SUCCESS':
      return {
        state: {
          ...cur,
          status: 'mpesa_sent',
          phoneError: '',
          paymentError: '',
          paymentStatus: event.message || '',
        },
        effects: [],
      };

    case 'SUBMIT_STRIPE': {
      if (cur.status === 'submitting_stripe' || cur.status === 'submitting_mpesa' || !cur.order) {
        return { state: cur, effects: [] };
      }
      return {
        state: {
          ...cur,
          status: 'submitting_stripe',
          phoneError: '',
          paymentError: '',
          paymentStatus: '',
        },
        effects: [
          {
            type: 'CALL_STRIPE',
            orderId: cur.order.orderId,
          },
        ],
      };
    }

    case 'STRIPE_SUCCESS':
      return {
        state: {
          ...cur,
          status: 'stripe_ready',
          phoneError: '',
          paymentError: '',
          paymentStatus: event.message || '',
        },
        effects: [],
      };

    case 'PAYMENT_FAIL': {
      const isPhoneError = event.code === 'INVALID_PHONE';
      return {
        state: {
          ...cur,
          status: 'awaiting_payment',
          phoneError: isPhoneError ? event.error || 'Enter a valid Kenyan M-PESA number.' : '',
          paymentError: isPhoneError ? '' : event.error || 'Payment could not be started.',
          paymentStatus: '',
        },
        effects: isPhoneError ? [{ type: 'FOCUS_PHONE' }] : [],
      };
    }

    case 'CLOSE_MODAL':
      return {
        state: createCheckoutFsmState(),
        effects: [],
      };

    default:
      return { state: cur, effects: [] };
  }
}

export function getCheckoutFsmView(state) {
  const cur = state || createCheckoutFsmState();
  const isSubmittingOrder = cur.status === 'submitting_order';
  const isSubmittingMpesa = cur.status === 'submitting_mpesa';
  const isSubmittingStripe = cur.status === 'submitting_stripe';
  const mpesaAllowed = Boolean(cur.order && cur.order.currency === 'KES');
  const anyPaymentBusy = isSubmittingMpesa || isSubmittingStripe;

  return {
    isSubmittingOrder,
    isSubmittingMpesa,
    isSubmittingStripe,
    mpesaAllowed,
    checkoutBtnLabel: isSubmittingOrder ? 'processing...' : 'checkout now →',
    mpesaBtnLabel: isSubmittingMpesa ? 'Sending STK...' : 'Send STK Push',
    stripeBtnLabel: isSubmittingStripe ? 'Connecting...' : 'Continue to Stripe →',
    mpesaDisabled: !mpesaAllowed || anyPaymentBusy,
    stripeDisabled: !cur.order || anyPaymentBusy,
  };
}
