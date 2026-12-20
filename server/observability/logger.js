const SENSITIVE_KEY_PATTERN =
  /password|passcode|secret|token|authorization|cookie|phone|msisdn|card|cvv|pan|api[-_]?key/i;

export function redactSensitive(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item));
  }
  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      clean[key] = '[REDACTED]';
    } else {
      clean[key] = redactSensitive(val);
    }
  }
  return clean;
}

function defaultSink(line) {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return;
  }
  process.stdout.write(`${line}\n`);
}

export function createLogger({ sink = defaultSink, service = 'dollhouse-api' } = {}) {
  function log(level, entry = {}) {
    const safeEntry = redactSensitive(entry);
    const envelope = {
      timestamp: new Date().toISOString(),
      level,
      service,
      ...safeEntry,
    };
    const serialized = JSON.stringify(envelope);
    if (typeof sink === 'function') {
      sink(serialized);
    }
    return envelope;
  }

  return {
    log,
    info: (entry) => log('info', entry),
    warn: (entry) => log('warn', entry),
    error: (entry) => log('error', entry),
  };
}
