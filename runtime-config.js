// Static fallback runtime config (used by scripts/serve.mjs & static preview).
// Live server (server/app.js) dynamically serves /runtime-config.js with useMockApi: false.
window.DOLLHOUSE_CONFIG = Object.assign(
  {
    apiBaseUrl: '/api/v1',
    useMockApi: true,
    timeoutMs: 8000,
  },
  window.DOLLHOUSE_CONFIG || {}
);
