const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const http = require('node:http');

const TEST_SECRET = 'test-secret-0123456789';

process.env.JWT_SECRET = TEST_SECRET;
process.env.LOGIN_RATE_LIMIT_MAX = '3';

const { checkJwtSecret } = require('../config/checkEnv');
const { authMiddleware, roleMiddleware } = require('../middleware/auth');

const app = require('../app');

let server;
let base;

function request(method, url, opts = {}) {
  return new Promise((resolve, reject) => {
    const b = opts.baseOverride || base;
    const u = new URL(url, b);
    const headers = { 'content-type': 'application/json', ...opts.headers };
    const body = opts.body ? JSON.stringify(opts.body) : undefined;
    if (body) headers['content-length'] = Buffer.byteLength(body);
    const req = http.request(
      { method, hostname: u.hostname, port: u.port, path: u.pathname, headers },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let json;
          try { json = JSON.parse(data); } catch { json = null; }
          resolve({ status: res.statusCode, headers: res.headers, body: json, text: data });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// -- checkJwtSecret tests -----------------------------------------------

describe('checkJwtSecret', () => {
  it('returns error when JWT_SECRET is missing', () => {
    const err = checkJwtSecret({});
    assert.ok(err);
    assert.match(err, /missing/i);
  });

  it('returns error when JWT_SECRET is too short', () => {
    const err = checkJwtSecret({ JWT_SECRET: 'short' });
    assert.ok(err);
    assert.match(err, /too short/i);
  });

  it('returns null for a valid secret', () => {
    const err = checkJwtSecret({ JWT_SECRET: 'this-is-16-chars' });
    assert.strictEqual(err, null);
  });
});

// -- authMiddleware unit tests ------------------------------------------

describe('authMiddleware', () => {
  it('returns 401 when no authorization header', (t) => {
    const req = { headers: {} };
    const res = { status(c) { this.code = c; return this; }, json(m) { this.msg = m; } };
    authMiddleware(req, res, () => assert.fail('should not call next'));
    assert.strictEqual(res.code, 401);
    assert.match(res.msg.message, /missing/i);
  });

  it('returns 401 with wrong secret', (t) => {
    const token = jwt.sign({ id: 1, role: 'student' }, 'wrong-secret');
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status(c) { this.code = c; return this; }, json(m) { this.msg = m; } };
    authMiddleware(req, res, () => assert.fail('should not call next'));
    assert.strictEqual(res.code, 401);
    assert.match(res.msg.message, /invalid token/i);
  });

  it('returns 401 with expired token', (t) => {
    const token = jwt.sign({ id: 1, role: 'student' }, TEST_SECRET, { expiresIn: '0s' });
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status(c) { this.code = c; return this; }, json(m) { this.msg = m; } };
    authMiddleware(req, res, () => assert.fail('should not call next'));
    assert.strictEqual(res.code, 401);
    assert.match(res.msg.message, /expired/i);
  });

  it('sets req.user with a valid token', (t) => {
    const token = jwt.sign({ id: 42, role: 'staff' }, TEST_SECRET);
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status() { return this; }, json() {} };
    let called = false;
    authMiddleware(req, res, () => { called = true; });
    assert.ok(called);
    assert.strictEqual(req.user.id, 42);
    assert.strictEqual(req.user.role, 'staff');
  });
});

// -- roleMiddleware unit tests ------------------------------------------

describe('roleMiddleware', () => {
  it('allows the correct role', () => {
    const req = { user: { role: 'admin' } };
    const res = { status(c) { this.code = c; return this; }, json(m) { this.msg = m; } };
    let called = false;
    roleMiddleware('admin')(req, res, () => { called = true; });
    assert.ok(called);
  });

  it('denies the wrong role', () => {
    const req = { user: { role: 'student' } };
    const res = { status(c) { this.code = c; return this; }, json(m) { this.msg = m; } };
    roleMiddleware('admin')(req, res, () => assert.fail('should not call next'));
    assert.strictEqual(res.code, 403);
  });
});

// -- App-level integration tests ----------------------------------------

describe('app routes (no database)', () => {
  before(() => {
    return new Promise((resolve) => {
      server = app.listen(0, () => {
        base = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(() => {
    if (server) server.close();
  });

  it('GET /api/health returns 200 with status ok', async () => {
    const res = await request('GET', '/api/health');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'ok');
  });

  it('GET /api/complaints with no token returns 401', async () => {
    const res = await request('GET', '/api/complaints');
    assert.strictEqual(res.status, 401);
  });

  it('GET /api/complaints with invalid token returns 401', async () => {
    const res = await request('GET', '/api/complaints', {
      headers: { authorization: 'Bearer invalidtoken' },
    });
    assert.strictEqual(res.status, 401);
  });

  it('POST /api/users/staff with no token returns 401', async () => {
    const res = await request('POST', '/api/users/staff', { body: {} });
    assert.strictEqual(res.status, 401);
  });

  it('POST /api/users/staff with student token returns 403', async () => {
    const token = jwt.sign({ id: 1, role: 'student' }, TEST_SECRET);
    const res = await request('POST', '/api/users/staff', {
      headers: { authorization: `Bearer ${token}` },
      body: {},
    });
    assert.strictEqual(res.status, 403);
  });

  it('POST /api/auth/login with empty body returns 400', async () => {
    const res = await request('POST', '/api/auth/login', { body: {} });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /email.*password/i);
  });
});

describe('rate limiting (separate server)', () => {
  let base;
  let srv;

  before(() => {
    return new Promise((resolve) => {
      srv = app.listen(0, () => {
        base = `http://localhost:${srv.address().port}`;
        resolve();
      });
    });
  });

  after(() => {
    srv.close();
  });

  it('rate limits POST /api/auth/login', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request('POST', '/api/auth/login', {
        baseOverride: base,
        body: { email: 'a@b.com', password: 'x' },
      });
      if (res.status === 429) {
        // rate limit kicked in earlier than expected, still a valid test
        return;
      }
    }
    const res = await request('POST', '/api/auth/login', {
      baseOverride: base,
      body: { email: 'a@b.com', password: 'x' },
    });
    assert.strictEqual(res.status, 429);
  });
});