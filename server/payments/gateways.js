import crypto from 'node:crypto';

function formatDarajaTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

function requireEnv(env, keys) {
  const missing = keys.filter((k) => !env[k] || String(env[k]).trim() === '');
  if (missing.length) {
    throw new Error(`MISSING_CONFIG: missing required env vars (${missing.join(', ')})`);
  }
}

async function fetchWithTimeout(fetchImpl, url, opts, timeoutMs) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...opts, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export function createPaymentGateways({
  mode = process.env.PAYMENT_MODE || 'stub',
  fetchImpl = globalThis.fetch,
  env = process.env,
  timeoutMs = 8000,
} = {}) {
  return {
    mode,

    async initiateMpesaStkPush({ orderId, phoneE164, amountCents }) {
      if (mode !== 'live') {
        return {
          checkoutRequestId: `ws_CO_${crypto.randomBytes(6).toString('hex')}`,
          providerMode: 'stub',
        };
      }

      requireEnv(env, [
        'MPESA_CONSUMER_KEY',
        'MPESA_CONSUMER_SECRET',
        'MPESA_SHORTCODE',
        'MPESA_PASSKEY',
        'MPESA_CALLBACK_URL',
      ]);

      const baseUrl = String(env.MPESA_BASE_URL || 'https://sandbox.safaricom.co.ke').replace(/\/+$/, '');
      const basicAuth = Buffer.from(`${env.MPESA_CONSUMER_KEY}:${env.MPESA_CONSUMER_SECRET}`, 'utf8').toString('base64');

      const tokenRes = await fetchWithTimeout(
        fetchImpl,
        `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
        { method: 'GET', headers: { Authorization: `Basic ${basicAuth}` } },
        timeoutMs
      );
      if (!tokenRes.ok) {
        throw new Error(`MPESA_OAUTH_HTTP_${tokenRes.status}`);
      }
      const tokenData = await tokenRes.json();
      const accessToken = tokenData?.access_token;
      if (!accessToken) {
        throw new Error('MPESA_OAUTH_NO_TOKEN');
      }

      const timestamp = formatDarajaTimestamp();
      const password = Buffer.from(`${env.MPESA_SHORTCODE}${env.MPESA_PASSKEY}${timestamp}`, 'utf8').toString('base64');
      const amountWholeKes = Math.max(1, Math.round(amountCents / 100));

      const stkRes = await fetchWithTimeout(
        fetchImpl,
        `${baseUrl}/mpesa/stkpush/v1/processrequest`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            BusinessShortCode: env.MPESA_SHORTCODE,
            Password: password,
            Timestamp: timestamp,
            TransactionType: 'CustomerPayBillOnline',
            Amount: amountWholeKes,
            PartyA: phoneE164,
            PartyB: env.MPESA_SHORTCODE,
            PhoneNumber: phoneE164,
            CallBackURL: env.MPESA_CALLBACK_URL,
            AccountReference: orderId,
            TransactionDesc: `dollhouse Y2K ${orderId}`,
          }),
        },
        timeoutMs
      );
      if (!stkRes.ok) {
        throw new Error(`MPESA_STK_HTTP_${stkRes.status}`);
      }
      const stkData = await stkRes.json();
      if (!stkData?.CheckoutRequestID) {
        throw new Error('MPESA_STK_NO_CHECKOUT_ID');
      }
      return {
        checkoutRequestId: stkData.CheckoutRequestID,
        providerMode: 'live',
      };
    },

    async createStripeCheckoutSession({
      orderId,
      amountCents,
      currency = 'USD',
      successUrl = 'https://dollhouse.world/?checkout=success',
      cancelUrl = 'https://dollhouse.world/?checkout=cancel',
    }) {
      if (mode !== 'live') {
        const paymentIntentId = `pi_${crypto.randomBytes(6).toString('hex')}`;
        return {
          paymentIntentId,
          sessionUrl: `https://checkout.stripe.test/pay/${paymentIntentId}`,
          providerMode: 'stub',
        };
      }

      requireEnv(env, ['STRIPE_SECRET_KEY']);
      const form = new URLSearchParams({
        mode: 'payment',
        success_url: successUrl,
        cancel_url: cancelUrl,
        'line_items[0][price_data][currency]': String(currency).toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(amountCents),
        'line_items[0][price_data][product_data][name]': `dollhouse Y2K Order ${orderId}`,
        'line_items[0][quantity]': '1',
        'metadata[orderId]': orderId,
      });

      const res = await fetchWithTimeout(
        fetchImpl,
        'https://api.stripe.com/v1/checkout/sessions',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Idempotency-Key': `checkout_${orderId}`,
          },
          body: form.toString(),
        },
        timeoutMs
      );
      if (!res.ok) {
        throw new Error(`STRIPE_HTTP_${res.status}`);
      }
      const data = await res.json();
      return {
        paymentIntentId: data.payment_intent || data.id,
        sessionUrl: data.url,
        providerMode: 'live',
      };
    },
  };
}
