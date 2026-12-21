import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMockDb, makeReq } from './mock-db.js';
import { handleChangePassword, handleAuthMe, handleForgotPassword, handleLogin, handleLogout, handleRefresh, handleRegister, handleResetPassword } from '../src/routes/auth.js';

const BASE_USER = {
  full_name: 'أحمد التجار',
  email: 'ahmed@example.com',
  password: 'Secret123!',
  role: 'vendor',
  organization_name: 'مؤشر التجار'
};

describe('auth routes', () => {
  it('registers a user with profile, organization, membership and subscription', async () => {
    const db = createMockDb();
    const result = await handleRegister(db, makeReq(BASE_USER));

    assert.equal(result.data.user.email, 'ahmed@example.com');
    assert.ok(result.data.access_token, 'register should return a session token');
    assert.ok(result.data.refresh_token);
    assert.equal(result.data.organization.name, 'مؤشر التجار');
    assert.equal(result.data.membership.role, 'owner');
    assert.equal(result.data.subscription.status, 'trialing');

    const { state } = db;
    assert.equal(state.profiles.length, 1);
    assert.equal(state.profiles[0].email, 'ahmed@example.com');
    assert.equal(state.profiles[0].display_name, 'أحمد التجار');
    assert.equal(state.organization_members.length, 1);
    assert.equal(state.organization_members[0].role, 'owner');
    assert.equal(state.organization_subscriptions.length, 1);
    assert.equal(state.registration_requests.length, 1);
    assert.equal(state.registration_requests[0].role, 'vendor');
    assert.equal(state.vendors.length, 1);
    assert.equal(state.vendors[0].vendor_type, 'company');
  });

  it('registers a customer without vendor onboarding', async () => {
    const db = createMockDb();
    const result = await handleRegister(db, makeReq({ ...BASE_USER, email: 'customer@example.com', role: 'customer' }));
    assert.equal(result.data.user.email, 'customer@example.com');
    assert.equal(db.state.vendors.length, 0);
    assert.equal(db.state.developer_proofs.length, 0);
  });

  it('creates a developer proof record for developer role', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq({ ...BASE_USER, email: 'dev@example.com', role: 'developer' }));
    assert.equal(db.state.developer_proofs.length, 1);
    assert.equal(db.state.vendors.length, 0);
  });

  it('rejects duplicate emails with 409', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    await assert.rejects(
      () => handleRegister(db, makeReq(BASE_USER)),
      (error) => error.status === 409 && error.code === 'EMAIL_EXISTS'
    );
  });

  it('rejects weak passwords and invalid emails', async () => {
    const db = createMockDb();
    await assert.rejects(
      () => handleRegister(db, makeReq({ ...BASE_USER, password: 'short' })),
      (error) => error.status === 400
    );
    await assert.rejects(
      () => handleRegister(db, makeReq({ ...BASE_USER, email: 'not-an-email' })),
      (error) => error.status === 400
    );
  });

  it('logs in with valid credentials and returns session context', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const result = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));

    assert.ok(result.data.access_token);
    assert.equal(result.data.email, 'ahmed@example.com');
    assert.equal(result.data.profile.display_name, 'أحمد التجار');
    assert.ok(result.data.permissions.org_admin);
    assert.ok(result.data.permissions.can_invoice);
    assert.equal(result.data.organizations.length, 1);
  });

  it('rejects invalid login with 401', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    await assert.rejects(
      () => handleLogin(db, makeReq({ email: BASE_USER.email, password: 'wrong-password' })),
      (error) => error.status === 401 && error.code === 'INVALID_CREDENTIALS'
    );
  });

  it('refreshes a session', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    const refreshed = await handleRefresh(db, makeReq({ refresh_token: login.data.refresh_token }));
    assert.ok(refreshed.data.access_token);
    assert.notEqual(refreshed.data.access_token, login.data.access_token);
  });

  it('returns session context for /auth/me', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    const me = await handleAuthMe(db, { headers: {} }, login.data.access_token);

    assert.equal(me.data.id, login.data.id);
    assert.equal(me.data.profile.email, 'ahmed@example.com');
    assert.ok(me.data.memberships.some((m) => m.role === 'owner'));
  });

  it('rejects /auth/me without a token', async () => {
    const db = createMockDb();
    await assert.rejects(
      () => handleAuthMe(db, { headers: {} }, undefined),
      (error) => error.status === 401
    );
  });

  it('logs out and invalidates the token', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    const result = await handleLogout(db, { headers: {} }, login.data.access_token);
    assert.equal(result.data.success, true);
    await assert.rejects(
      () => handleAuthMe(db, { headers: {} }, login.data.access_token),
      (error) => error.status === 401
    );
  });
});

describe('change password', () => {
  it('changes the password and invalidates the old one', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));

    const result = await handleChangePassword(
      db,
      makeReq({ current_password: BASE_USER.password, new_password: 'NewSecret456!' }),
      login.data.access_token
    );
    assert.equal(result.data.success, true);

    await assert.rejects(
      () => handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password })),
      (error) => error.status === 401
    );
    const relogin = await handleLogin(db, makeReq({ email: BASE_USER.email, password: 'NewSecret456!' }));
    assert.ok(relogin.data.access_token);
  });

  it('rejects a wrong current password with 403', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    await assert.rejects(
      () => handleChangePassword(db, makeReq({ current_password: 'wrong-pass', new_password: 'NewSecret456!' }), login.data.access_token),
      (error) => error.status === 403 && error.code === 'INVALID_CREDENTIALS'
    );
  });

  it('rejects a new password shorter than 8 characters', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    await assert.rejects(
      () => handleChangePassword(db, makeReq({ current_password: BASE_USER.password, new_password: 'short' }), login.data.access_token),
      (error) => error.status === 400
    );
  });

  it('rejects a new password identical to the current one', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    await assert.rejects(
      () => handleChangePassword(db, makeReq({ current_password: BASE_USER.password, new_password: BASE_USER.password }), login.data.access_token),
      (error) => error.status === 400
    );
  });

  it('requires both password fields', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    await assert.rejects(
      () => handleChangePassword(db, makeReq({ current_password: BASE_USER.password }), login.data.access_token),
      (error) => error.status === 400
    );
  });

  it('requires an authenticated session', async () => {
    const db = createMockDb();
    await assert.rejects(
      () => handleChangePassword(db, makeReq({ current_password: 'old', new_password: 'newpassword' }), undefined),
      (error) => error.status === 401
    );
  });
});

describe('forgot password', () => {
  it('sends a recovery email pointing at the reset page', async () => {
    const db = createMockDb();
    const result = await handleForgotPassword(db, makeReq({ email: 'user@example.com' }));
    assert.equal(result.data.success, true);
    assert.equal(db.state.recoverCalls.length, 1);
    assert.equal(db.state.recoverCalls[0].email, 'user@example.com');
    assert.ok(db.state.recoverCalls[0].redirectTo.endsWith('/store/reset-password.html'));
  });

  it('rejects an invalid email format', async () => {
    const db = createMockDb();
    await assert.rejects(
      () => handleForgotPassword(db, makeReq({ email: 'not-an-email' })),
      (error) => error.status === 400
    );
  });

  it('returns the same message when the mailer errors (no enumeration)', async () => {
    const db = createMockDb();
    db.state.recoverError = Object.assign(new Error('smtp down'), { status: 400 });
    const result = await handleForgotPassword(db, makeReq({ email: 'user@example.com' }));
    assert.equal(result.data.success, true);
  });

  it('surfaces rate-limit errors', async () => {
    const db = createMockDb();
    db.state.recoverError = Object.assign(new Error('rate limited'), { status: 429 });
    await assert.rejects(
      () => handleForgotPassword(db, makeReq({ email: 'user@example.com' })),
      (error) => error.status === 429
    );
  });
});

describe('reset password', () => {
  it('sets a new password using a valid recovery token', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));

    const result = await handleResetPassword(db, makeReq({ new_password: 'BrandNew789!' }), login.data.access_token);
    assert.equal(result.data.success, true);

    await assert.rejects(
      () => handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password })),
      (error) => error.status === 401
    );
    const relogin = await handleLogin(db, makeReq({ email: BASE_USER.email, password: 'BrandNew789!' }));
    assert.ok(relogin.data.access_token);
  });

  it('rejects an invalid recovery token', async () => {
    const db = createMockDb();
    await assert.rejects(
      () => handleResetPassword(db, makeReq({ new_password: 'BrandNew789!' }), 'invalid-token'),
      (error) => error.status === 401
    );
  });

  it('rejects a weak new password', async () => {
    const db = createMockDb();
    await handleRegister(db, makeReq(BASE_USER));
    const login = await handleLogin(db, makeReq({ email: BASE_USER.email, password: BASE_USER.password }));
    await assert.rejects(
      () => handleResetPassword(db, makeReq({ new_password: 'short' }), login.data.access_token),
      (error) => error.status === 400
    );
  });

  it('requires an authenticated session', async () => {
    const db = createMockDb();
    await assert.rejects(
      () => handleResetPassword(db, makeReq({ new_password: 'BrandNew789!' }), undefined),
      (error) => error.status === 401
    );
  });
});
