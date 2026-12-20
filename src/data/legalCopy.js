export const LEGAL_UPDATED_AT = 'December 20, 2026';

export const COOKIE_CATEGORIES = Object.freeze([
  {
    id: 'necessary',
    label: 'Strictly Necessary',
    purpose: 'Keep your shopping cart, session, CSRF protection, and login working.',
    examples: 'guest_token, session_id, csrf_token',
    required: true,
    defaultEnabled: true,
  },
  {
    id: 'preferences',
    label: 'Preferences',
    purpose: 'Remember UI state such as currency toggle (KES/USD) and dismissed notices.',
    examples: 'currency_pref, cookie_consent',
    required: false,
    defaultEnabled: false,
  },
  {
    id: 'analytics',
    label: 'Analytics',
    purpose: 'Measure traffic, funnel drop-off, and A/B test improvements using anonymized telemetry.',
    examples: 'anonymized session telemetry',
    required: false,
    defaultEnabled: false,
  },
  {
    id: 'marketing',
    label: 'Marketing',
    purpose: 'Track campaign attribution (UTM tags) and Friday drop effectiveness.',
    examples: 'UTM attribution cookie',
    required: false,
    defaultEnabled: false,
  },
]);

export const LEGAL_DOCS = Object.freeze({
  terms: {
    id: 'terms',
    tabLabel: 'Terms',
    title: 'Terms & Conditions',
    windowTitle: 'terms_and_conditions.txt',
    updatedAt: LEGAL_UPDATED_AT,
    intro: 'Storefront: dollhouse (Nairobi, Kenya & International) • Support: support@dollhouse.world',
    sections: [
      {
        heading: '1.1 Welcome & Acceptance',
        items: [
          'By browsing, creating an account, or placing an order on dollhouse, you agree to these Terms & Conditions, our Privacy Policy, and our Cookie Policy.',
        ],
      },
      {
        heading: '1.2 Products, Pricing & Currency',
        items: [
          'All prices are displayed in Kenyan Shillings (KES / KSh) for local Kenya orders and US Dollars (USD / $) for international orders.',
          'All prices are calculated in exact minor units (cents) and, where applicable in Kenya, are inclusive of standard 16% VAT.',
          'We reserve the right to update product availability, pricing, and descriptions at any time before an order is confirmed.',
        ],
      },
      {
        heading: '1.3 Orders & Payment',
        items: [
          'Local orders are processed via M-PESA STK Push (Lipa Na M-PESA Online).',
          'International orders are processed via Stripe Checkout (major credit/debit cards and supported digital wallets).',
          'An order is only confirmed once payment verification succeeds and an order confirmation is dispatched.',
        ],
      },
      {
        heading: '1.4 Promo Codes',
        items: [
          'Promo codes such as Y2KBABE10 (10% off eligible cart subtotal) are case-insensitive, limited to one promo code per order, and subject to campaign validity dates.',
          'Promo discounts apply to the item subtotal before shipping and do not apply to gift card purchases unless stated otherwise.',
        ],
      },
      {
        heading: '1.5 Shipping, Cancellations & Returns',
        items: [
          'Order Cancellation: You may cancel an order while its status is pending or paid (prior to picking/dispatch). Once dispatched, cancellations follow the Returns Policy.',
          'Returns & Exchanges: Unworn, unwashed items in original packaging with tags intact may be returned within 14 calendar days of delivery.',
        ],
      },
      {
        heading: '1.6 Intellectual Property, Liability & Governing Law',
        items: [
          'All dollhouse branding, Y2K artwork, custom SVGs, copy, and curated visuals belong to dollhouse and may not be copied or resold without permission.',
          'dollhouse is not liable for indirect or consequential losses beyond the value of the order placed, except where prohibited by law.',
          'These terms are governed by the laws of Kenya.',
        ],
      },
    ],
  },
  privacy: {
    id: 'privacy',
    tabLabel: 'Privacy',
    title: 'Privacy Policy',
    windowTitle: 'privacy_policy.txt',
    updatedAt: LEGAL_UPDATED_AT,
    intro: 'Aligned with Kenya Data Protection Act principles and GDPR-style user controls.',
    sections: [
      {
        heading: '2.1 What We Collect',
        items: [
          'Account & Order Info: Name, email address, phone number (for M-PESA STK Push and delivery coordination), and shipping address.',
          'Session & Cart Info: Signed guest_token or authenticated session cookie to preserve your shopping bag.',
          'Marketing Info: Email address when you opt in to join the club! for drops and secret codes.',
          'Technical & Usage Info: Basic device, browser, and anonymized analytics events only where permitted by your cookie settings.',
        ],
      },
      {
        heading: '2.2 How We Use Your Information',
        items: [
          'To process orders, trigger M-PESA or Stripe payments, arrange delivery, and send transactional receipts/tracking alerts.',
          'To prevent fraud, enforce rate limits, and keep the storefront secure.',
          'To send Friday drop emails and promotional codes only if you opt in.',
        ],
      },
      {
        heading: '2.3 Security & Retention',
        items: [
          'Passwords are hashed using Argon2id (never stored in plaintext).',
          'All traffic is encrypted via HTTPS / TLS 1.3, and we never store raw card numbers on our servers.',
          'Order accounting records are retained as required by law; inactive accounts can be anonymized upon deletion request.',
        ],
      },
      {
        heading: '2.4 Your Data Rights (Kenya Data Protection Act & GDPR Principles)',
        items: [
          'Access & Export: Request a copy of your personal data in JSON or CSV format.',
          'Correct: Update inaccurate contact or shipping details.',
          'Delete: Request account deletion/anonymization (excluding anonymized statutory order accounting records).',
          'Unsubscribe: Opt out of marketing emails at any time via the unsubscribe link in every email.',
        ],
      },
    ],
  },
  cookies: {
    id: 'cookies',
    tabLabel: 'Cookies',
    title: 'Cookie Policy & Preferences',
    windowTitle: 'cookie_preferences.exe',
    updatedAt: LEGAL_UPDATED_AT,
    intro: 'Cookies are small text files stored in your browser that help remember your cart, session, and preferences.',
    sections: [
      {
        heading: '3.1 Managing Your Preferences',
        items: [
          'Strictly necessary cookies are always enabled so your shopping bag, login session, and security protections work reliably.',
          'You can opt in or withdraw consent for Preferences, Analytics, and Marketing cookies below at any time.',
        ],
      },
    ],
  },
  faq: {
    id: 'faq',
    tabLabel: 'FAQ',
    title: 'Frequently Asked Questions',
    windowTitle: 'help_center_faq.hlp',
    updatedAt: LEGAL_UPDATED_AT,
    intro: 'Quick answers about drops, promo codes, payments, returns, and support response times.',
    sections: [
      {
        heading: 'Promo Codes & Discounts',
        items: [
          'Click ok inside the new message! popup window on the desktop homepage to unlock Y2KBABE10 (10% off eligible subtotal).',
          'One promo code can be applied per order. Codes are case-insensitive (y2kbabe10 works the same as Y2KBABE10).',
        ],
      },
      {
        heading: 'Payments',
        items: [
          'Locally in Kenya, pay directly with M-PESA STK Push.',
          'Internationally, pay securely via Stripe (Visa, Mastercard, American Express, and supported digital wallets).',
          'Kenya domestic pricing is inclusive of standard 16% VAT.',
        ],
      },
      {
        heading: 'Support Response Times (SLA Matrix)',
        items: [
          'P0 — Payment charged / missing order: Acknowledged under 1 hour, resolved under 4 hours.',
          'P1 — Damaged, wrong item, or delivery delay: Acknowledged under 4 hours, resolved under 24 hours.',
          'P2 — Sizing, promo, or general questions: Acknowledged under 12 hours, resolved under 48 hours.',
        ],
      },
    ],
  },
  shipping: {
    id: 'shipping',
    tabLabel: 'Shipping',
    title: 'Shipping & Delivery',
    windowTitle: 'shipping_rates.txt',
    updatedAt: LEGAL_UPDATED_AT,
    intro: 'Orders process within 24 to 48 business hours with SMS/email tracking dispatched upon pickup.',
    sections: [
      {
        heading: 'Free Shipping Thresholds',
        items: [
          'Domestic Kenya: Free standard shipping on qualifying orders of KSh 2,500+ (after discounts).',
          'International: Free standard shipping on qualifying orders of $50.00+ USD (after discounts).',
          'Express shipping is excluded from free shipping unless a specific promo applies.',
        ],
      },
      {
        heading: 'Delivery Zones & Rates',
        items: [
          'Nairobi Urban Core (Same-Day, order before 13:00 EAT): KSh 400 (up to 5 kg).',
          'Nairobi Outskirts / Metros (24–48 hrs): KSh 250 (up to 5 kg).',
          'Rest of Kenya Regional (2–4 business days): KSh 450 (up to 3 kg).',
          'International Standard (7–14 business days): $25.00 USD (up to 1 kg).',
          'International Express / DHL (2–5 business days): $45.00 USD (up to 1 kg).',
        ],
      },
    ],
  },
  returns: {
    id: 'returns',
    tabLabel: 'Returns',
    title: 'Returns & Exchanges',
    windowTitle: 'returns_policy.txt',
    updatedAt: LEGAL_UPDATED_AT,
    intro: 'Easy 14-day returns and size exchanges for unworn items in original packaging.',
    sections: [
      {
        heading: 'Eligibility Window',
        items: [
          'Unworn, unwashed merchandise retained in its original branded packaging with tags intact may be returned within 14 calendar days of delivery.',
        ],
      },
      {
        heading: 'How to Start a Return or Exchange',
        items: [
          'Email support@dollhouse.world or message us on WhatsApp with your orderId, item SKU, reason for return, and photos if the item arrived damaged or incorrect.',
          'Once approved, we arrange a prepaid return label or reverse courier collection, inspect inbound goods, and process your refund or replacement.',
        ],
      },
    ],
  },
});
