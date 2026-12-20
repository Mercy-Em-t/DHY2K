const INVISIBLE_CHARS_RE = /[\u200B-\u200D\u2060\uFEFF\u00A0]/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x1F\x7F]/g;
const PROMO_RE = /^[A-Z0-9]{4,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function stripInvisibleChars(input) {
  if (typeof input !== 'string') return '';
  return input.replace(INVISIBLE_CHARS_RE, '');
}

export function sanitizeSearchQuery(input) {
  if (typeof input !== 'string') {
    return { valid: false, value: '', error: 'Search query must be text' };
  }
  const cleaned = stripInvisibleChars(input)
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length > 100) {
    return {
      valid: false,
      value: cleaned.slice(0, 100),
      error: 'Search query must be 100 characters or fewer',
    };
  }
  return { valid: true, value: cleaned };
}

export function sanitizePromoCode(input) {
  if (typeof input !== 'string') {
    return { valid: false, value: '', error: 'enter a code' };
  }
  const cleaned = stripInvisibleChars(input).trim().toUpperCase();
  if (!cleaned.length) {
    return { valid: false, value: '', error: 'enter a code' };
  }
  if (!PROMO_RE.test(cleaned)) {
    return { valid: false, value: cleaned, error: 'invalid or expired code' };
  }
  return { valid: true, value: cleaned };
}

export function sanitizeEmail(input) {
  if (typeof input !== 'string') {
    return { valid: false, value: '', error: 'please enter a valid email' };
  }
  const cleaned = stripInvisibleChars(input).trim().toLowerCase();
  if (cleaned.length < 6 || cleaned.length > 254 || /\s/.test(cleaned) || !EMAIL_RE.test(cleaned)) {
    return { valid: false, value: cleaned, error: 'please enter a valid email' };
  }
  return { valid: true, value: cleaned };
}

export function sanitizeQuantity(val, maxStock = 99) {
  if (typeof val !== 'number' || !Number.isInteger(val) || Number.isNaN(val)) {
    return { valid: false, value: null, error: 'Quantity must be a whole number' };
  }
  if (val < 0) {
    return { valid: false, value: null, error: 'Quantity cannot be negative' };
  }
  if (val === 0) {
    return { valid: true, value: 0, remove: true };
  }
  if (val > 99) {
    return { valid: false, value: null, error: 'Maximum 99 items per order' };
  }
  if (typeof maxStock === 'number' && val > maxStock) {
    return { valid: false, value: null, error: `Only ${maxStock} left in stock` };
  }
  return { valid: true, value: val, remove: false };
}

export function validatePriceCents(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 9999900;
}

export function normalizeTrackIndex(index, length) {
  if (!Number.isInteger(length) || length <= 0) return 0;
  if (typeof index !== 'number' || !Number.isInteger(index) || Number.isNaN(index)) {
    return 0;
  }
  return ((index % length) + length) % length;
}

export function sanitizeFullName(input) {
  if (typeof input !== 'string') {
    return { valid: false, value: '', error: 'Please enter your name (1–120 characters).' };
  }
  const cleaned = stripInvisibleChars(input)
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned.length || cleaned.length > 120) {
    return {
      valid: false,
      value: cleaned.slice(0, 120),
      error: 'Please enter your name (1–120 characters).',
    };
  }
  return { valid: true, value: cleaned };
}

export function sanitizePassword(input, { isRegister = false } = {}) {
  if (typeof input !== 'string' || input.length === 0) {
    return { valid: false, code: 'INVALID_PASSWORD', error: 'Password is required.' };
  }
  if (input.trim().length === 0) {
    return { valid: false, code: 'INVALID_PASSWORD', error: 'Password cannot be blank spaces.' };
  }
  if (input.length > 128) {
    return { valid: false, code: 'INVALID_PASSWORD', error: 'Password must be 128 characters or fewer.' };
  }
  if (isRegister && input.length < 6) {
    return { valid: false, code: 'PASSWORD_TOO_SHORT', error: 'Password must be at least 6 characters.' };
  }
  return { valid: true, value: input };
}

export function sanitizeKenyaPhone(rawPhone) {
  const invalid = {
    valid: false,
    value: '',
    code: 'INVALID_PHONE',
    error: 'Enter a valid Kenyan M-PESA number (e.g. 0712345678 or +254712345678).',
  };
  if (typeof rawPhone !== 'string') return invalid;
  const digits = stripInvisibleChars(rawPhone).replace(/\D/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return { valid: true, value: digits };
  if (/^0[17]\d{8}$/.test(digits)) return { valid: true, value: `254${digits.slice(1)}` };
  if (/^[17]\d{8}$/.test(digits)) return { valid: true, value: `254${digits}` };
  return invalid;
}
