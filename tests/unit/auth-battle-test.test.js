// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import { createAppServer } from '../../server/app.js';
import { formatApiError, createApiClient } from '../../apiClient.js';
import { createAuthFsmState, transitionAuthFsm } from '../../src/fsm/authFSM.js';
import { sanitizeFullName, sanitizePassword } from '../../src/utils/sanitize.js';

describe('Auth Battle-Test Suite — authFSM, Errors, Password Security, Attacks & Soft Delete', () => {
  const activeServers = [];

  afterEach(async () => {
    while (activeServers.length) {
      await activeServers.pop().close();
    }
  });

  describe('1. formatApiError preserves exact auth error messages', () => {
    it('never swallows specific password, credential, duplicate, or deactivation errors', () => {
      expect(
        formatApiError({ code: 'BAD_REQUEST', message: 'Password must be at least 6 characters.' })
      ).toBe('Password must be at least 6 characters.');
      expect(
        formatApiError({ code: 'PASSWORD_TOO_SHORT', message: 'Password must be at least 6 characters.' })
      ).toBe('Password must be at least 6 characters.');
      expect(
        formatApiError({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' })
      ).toBe('Invalid email or password.');
      expect(
        formatApiError({ code: 'EMAIL_EXISTS', message: 'An account with this email already exists.' })
      ).toBe('An account with this email already exists.');
      expect(
        formatApiError({ code: 'ACCOUNT_DEACTIVATED', message: 'This account has been deactivated.' })
      ).toBe('This account has been deactivated.');
    });
  });

  describe('2. Pure authFSM & Sanitizers', () => {
    it('rejects blank names, whitespace-only passwords, short passwords, >128 passwords, and double submits', () => {
      expect(sanitizeFullName('   ').valid).toBe(false);
      expect(sanitizeFullName('A'.repeat(121)).valid).toBe(false);
      expect(sanitizeFullName('  Mercy\u200B  Emurugat  ').value).toBe('Mercy Emurugat');

      expect(sanitizePassword('', { isRegister: true }).valid).toBe(false);
      expect(sanitizePassword('      ', { isRegister: true }).error).toContain('blank spaces');
      expect(sanitizePassword('..', { isRegister: true }).code).toBe('PASSWORD_TOO_SHORT');
      expect(sanitizePassword('x'.repeat(129), { isRegister: true }).valid).toBe(false);

      // FSM validation + focus first invalid field
      let state = createAuthFsmState({ tab: 'register' });
      const bad = transitionAuthFsm(state, {
        type: 'SUBMIT_REGISTER',
        fullName: 'Mercy',
        email: 'MEM',
        password: '..',
      });
      expect(bad.state.status).toBe('error');
      expect(bad.state.fieldErrors.regEmail).toContain('valid email');
      expect(bad.state.fieldErrors.regPassword).toContain('at least 6 characters');
      expect(bad.effects).toEqual([{ type: 'FOCUS_FIELD', field: 'regEmail' }]);

      // Valid submit locks button against double click
      const good = transitionAuthFsm(bad.state, {
        type: 'SUBMIT_REGISTER',
        fullName: 'Mercy',
        email: '\u200BMERCY@DOLLHOUSE.WORLD ',
        password: 'validPassword1',
      });
      expect(good.state.status).toBe('submitting');
      expect(good.effects).toEqual([
        { type: 'CALL_REGISTER', fullName: 'Mercy', email: 'mercy@dollhouse.world', password: 'validPassword1' },
      ]);

      const doubleClick = transitionAuthFsm(good.state, {
        type: 'SUBMIT_REGISTER',
        fullName: 'Mercy',
        email: 'mercy@dollhouse.world',
        password: 'validPassword1',
      });
      expect(doubleClick.effects).toEqual([]);

      // 2-step soft-delete transitions
      const authed = transitionAuthFsm(good.state, { type: 'AUTH_SUCCESS' }).state;
      const reqDel = transitionAuthFsm(authed, { type: 'REQUEST_DELETE' }).state;
      expect(reqDel.confirmDeleteOpen).toBe(true);
      const cancelDel = transitionAuthFsm(reqDel, { type: 'CANCEL_DELETE' }).state;
      expect(cancelDel.confirmDeleteOpen).toBe(false);
      const reqDel2 = transitionAuthFsm(cancelDel, { type: 'REQUEST_DELETE' }).state;
      const confDel = transitionAuthFsm(reqDel2, { type: 'CONFIRM_DELETE_START' });
      expect(confDel.state.status).toBe('submitting');
      expect(confDel.effects).toEqual([{ type: 'CALL_SOFT_DELETE' }]);
    });

    it('mock apiClient enforces duplicate email, password check, and soft-delete lockout', async () => {
      const client = createApiClient({ useMockApi: true });
      const r1 = await client.register({ fullName: 'Mercy', email: 'mercy@dollhouse.world', password: 'secretPassword' });
      expect(r1.status).toBe(201);

      const dup = await client.register({ fullName: 'Mercy', email: 'mercy@dollhouse.world', password: 'otherPassword' });
      expect(dup.status).toBe(409);
      expect(dup.error.code).toBe('EMAIL_EXISTS');

      await client.logout();
      const badPw = await client.login({ email: 'mercy@dollhouse.world', password: 'wrongPassword' });
      expect(badPw.status).toBe(401);
      expect(badPw.error.code).toBe('INVALID_CREDENTIALS');

      const good = await client.login({ email: 'mercy@dollhouse.world', password: 'secretPassword' });
      expect(good.status).toBe(200);

      const del = await client.deleteMyAccount();
      expect(del.status).toBe(200);
      expect(del.data.softDeleted).toBe(true);

      const locked = await client.login({ email: 'mercy@dollhouse.world', password: 'secretPassword' });
      expect(locked.status).toBe(401);
      expect(locked.error.code).toBe('ACCOUNT_DEACTIVATED');
    });
  });

  describe('3. Live Server Attack Matrix, Argon2id Hashing, Rate Limits & Zero Permanent Delete', () => {
    it('serves /runtime-config.js with useMockApi: false, hashes passwords with Argon2id, blocks attacks & soft-deletes only', async () => {
      const logs = [];
      const app = createAppServer({
        dbPath: ':memory:',
        enforceCsrf: true,
        rateLimits: { auth: { max: 8, windowMs: 60_000 } },
        logSink: (line) => logs.push(line),
      });
      activeServers.push(app);
      const { url } = await app.listen(0);

      // Live runtime config serves useMockApi: false
      const cfgRes = await fetch(`${url}/runtime-config.js`);
      expect(cfgRes.status).toBe(200);
      expect(await cfgRes.text()).toContain('useMockApi: false');

      // Acquire CSRF token
      const csrfRes = await fetch(`${url}/api/v1/auth/csrf`);
      const csrfToken = (await csrfRes.json()).data.csrfToken;
      const csrfCookie = (csrfRes.headers.getSetCookie ? csrfRes.headers.getSetCookie() : [csrfRes.headers.get('set-cookie')])
        .find((c) => c && c.startsWith('dh_csrf='))
        .split(';')[0];

      const post = (p, body, extraCookie = '') =>
        fetch(`${url}/api/v1${p}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken,
            Cookie: extraCookie ? `${csrfCookie}; ${extraCookie}` : csrfCookie,
          },
          body: JSON.stringify(body),
        });

      // Reject 6-space whitespace password
      const spacePw = await post('/auth/register', { fullName: 'Mercy', email: 'space@dollhouse.world', password: '      ' });
      expect(spacePw.status).toBe(400);
      expect((await spacePw.json()).error.message).toContain('blank spaces');

      // Reject SQLi email
      const sqli = await post('/auth/login', { email: "' OR 1=1--", password: 'secretPassword' });
      expect(sqli.status).toBe(400);
      expect((await sqli.json()).error.code).toBe('INVALID_EMAIL');

      // Valid register with XSS string in fullName
      const plainPw = 'My$uperSecretY2K!';
      const reg = await post('/auth/register', {
        fullName: '<img src=x onerror=alert(1)>',
        email: 'battle@dollhouse.world',
        password: plainPw,
      });
      expect(reg.status).toBe(201);
      const sessCookie = (reg.headers.getSetCookie ? reg.headers.getSetCookie() : [reg.headers.get('set-cookie')])
        .find((c) => c && c.startsWith('dh_session='))
        .split(';')[0];

      // Password never stored in plaintext, never logged, never exported
      const dbUser = app.db.prepare("SELECT * FROM users WHERE email = 'battle@dollhouse.world'").get();
      expect(dbUser.password_hash.startsWith('$argon2id$')).toBe(true);
      expect(dbUser.password_hash).not.toContain(plainPw);
      expect(logs.join('\n')).not.toContain(plainPw);

      // Duplicate register -> 409 EMAIL_EXISTS
      const dup = await post('/auth/register', { fullName: 'Dup', email: 'battle@dollhouse.world', password: plainPw });
      expect(dup.status).toBe(409);
      expect((await dup.json()).error.code).toBe('EMAIL_EXISTS');

      // Create cart item before soft delete to verify ZERO rows deleted anywhere
      await post('/cart/items', { productId: 'starlet-bag', quantity: 1, currency: 'KES' }, sessCookie);
      const countsBefore = {
        users: app.db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
        carts: app.db.prepare('SELECT COUNT(*) AS c FROM carts').get().c,
        cartItems: app.db.prepare('SELECT COUNT(*) AS c FROM cart_items').get().c,
        sessions: app.db.prepare('SELECT COUNT(*) AS c FROM user_sessions').get().c,
      };

      // Soft delete
      const delRes = await fetch(`${url}/api/v1/me`, {
        method: 'DELETE',
        headers: {
          'X-CSRF-Token': csrfToken,
          Cookie: `${csrfCookie}; ${sessCookie}`,
        },
      });
      expect(delRes.status).toBe(200);
      expect((await delRes.json()).data.softDeleted).toBe(true);

      const countsAfter = {
        users: app.db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
        carts: app.db.prepare('SELECT COUNT(*) AS c FROM carts').get().c,
        cartItems: app.db.prepare('SELECT COUNT(*) AS c FROM cart_items').get().c,
        sessions: app.db.prepare('SELECT COUNT(*) AS c FROM user_sessions').get().c,
      };
      expect(countsAfter).toEqual(countsBefore);

      const softUser = app.db.prepare("SELECT email, deleted_at FROM users WHERE email = 'battle@dollhouse.world'").get();
      expect(softUser.deleted_at).toBeTruthy();

      // Burst requests hit 429 RATE_LIMITED
      let saw429 = false;
      for (let i = 0; i < 6; i += 1) {
        const r = await post('/auth/login', { email: 'battle@dollhouse.world', password: plainPw });
        if (r.status === 429) {
          saw429 = true;
          break;
        }
      }
      expect(saw429).toBe(true);
    });
  });
});
