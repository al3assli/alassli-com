/**
 * Auth API Routes — Supabase Auth + profile/organization bootstrap
 * Mounted at /api/v1/auth
 */

import { authToken, fail, readJson, requireFields } from '../http.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = new Set(['customer', 'vendor', 'developer']);

function normalizeUser(payload) {
  if (!payload) return null;
  return payload.user || payload;
}

function clean(value, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}

function addDays(date, days) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function passwordGrantError(error) {
  const details = error.details || {};
  const code = details.error_code || details.code || '';
  if (error.status === 400 || code.includes('credentials') || /invalid login|email or password/i.test(error.message)) {
    return fail('البريد الإلكتروني أو كلمة المرور غير صحيحة', 401, 'INVALID_CREDENTIALS');
  }
  return error;
}

/**
 * GET /api/v1/auth/me — current user session context
 */
export async function handleAuthMe(db, req, token) {
  const activeToken = token || authToken(req);
  if (!activeToken) fail('Bearer token is required', 401, 'UNAUTHORIZED');

  let authUser;
  try {
    authUser = normalizeUser(await db.authUser(activeToken));
  } catch (error) {
    fail('Session is invalid or expired', 401, 'UNAUTHORIZED');
  }
  if (!authUser?.id) fail('Session is invalid or expired', 401, 'UNAUTHORIZED');

  const [profiles, memberRows, platformRows] = await Promise.all([
    db.select('profiles', { id: `eq.${authUser.id}`, select: 'id,display_name,email,phone,locale,account_status,metadata' }),
    db.select('organization_members', { user_id: `eq.${authUser.id}`, select: 'organization_id,role,status' }),
    db.select('platform_roles', { user_id: `eq.${authUser.id}`, select: 'role' })
  ]);

  const activeMemberships = (memberRows || []).filter((row) => row.status === 'active');
  const orgIds = new Set(activeMemberships.map((row) => row.organization_id));
  const allOrganizations = orgIds.size
    ? await db.select('organizations', { id: `in.(${[...orgIds].join(',')})`, select: 'id,name,legal_name,status,metadata' })
    : [];
  const organizations = (Array.isArray(allOrganizations) ? allOrganizations : []).filter((org) => orgIds.has(org.id));

  const roles = [...new Set([
    ...(platformRows || []).map((row) => row.role),
    ...activeMemberships.map((row) => row.role)
  ])];
  const isStaff = (platformRows || []).some((row) => ['operations', 'platform_admin', 'platform_owner'].includes(row.role));

  return {
    data: {
      id: authUser.id,
      email: authUser.email,
      profile: profiles?.[0] || null,
      roles,
      organizations,
      memberships: activeMemberships,
      permissions: {
        platform_staff: isStaff,
        org_admin: activeMemberships.some((row) => ['owner', 'manager'].includes(row.role)),
        can_invoice: activeMemberships.some((row) => ['owner', 'manager'].includes(row.role)) || isStaff,
        can_support: true,
        can_message: true
      }
    }
  };
}

/**
 * POST /api/v1/auth/register
 */
export async function handleRegister(db, req) {
  const body = await readJson(req);
  requireFields(body, ['full_name', 'email', 'password']);
  const fullName = clean(body.full_name, 120);
  const email = clean(body.email, 200).toLowerCase();
  const password = String(body.password || '');
  const phone = body.phone ? clean(body.phone, 40) : null;
  const role = ROLES.has(body.role) ? body.role : 'customer';
  const region = clean(body.region || 'saudi_arabia', 60);
  const organizationName = clean(body.organization_name || fullName, 160);

  if (!EMAIL_RE.test(email)) fail('صيغة البريد الإلكتروني غير صحيحة', 400, 'VALIDATION_ERROR');
  if (password.length < 8) fail('كلمة المرور يجب أن تكون 8 أحرف على الأقل', 400, 'VALIDATION_ERROR');
  if (!fullName) fail('الاسم مطلوب', 400, 'VALIDATION_ERROR');

  let created;
  try {
    created = normalizeUser(await db.adminCreateUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, locale: 'ar', role },
      app_metadata: { provider: 'email', platform_role: role, region }
    }));
  } catch (error) {
    const details = error.details || {};
    if (error.status === 422 || /already registered|already exists/i.test(error.message)) {
      fail('هذا البريد مسجل مسبقاً، سجّل الدخول بدلاً من ذلك', 409, 'EMAIL_EXISTS');
    }
    throw error;
  }

  const userId = created?.id;
  if (!userId) fail('تعذر إنشاء الحساب', 502, 'USER_CREATE_FAILED');

  try {
    await db.update('profiles', { id: `eq.${userId}` }, {
      display_name: fullName,
      email,
      phone,
      locale: 'ar',
      account_status: 'active'
    });
  } catch {
    // The auth trigger already created the profile; a failed enrichment must
    // not leave a half-registered account.
  }

  let organization = null;
  try {
    const orgRows = await db.insert('organizations', [{
      name: organizationName,
      legal_name: role === 'customer' ? null : organizationName,
      metadata: { source: 'register', role, region }
    }]);
    organization = Array.isArray(orgRows) ? orgRows[0] : orgRows;

    if (organization?.id) {
      await db.insert('organization_members', [{
        organization_id: organization.id,
        user_id: userId,
        role: 'owner',
        status: 'active'
      }]);
    }
  } catch {
    organization = null;
  }

  let subscription = null;
  if (organization?.id) {
    try {
      const plans = await db.select('subscription_plans', { code: 'eq.starter_monthly', select: 'id' });
      const plan = plans?.[0];
      if (plan?.id) {
        const now = new Date();
        const rows = await db.insert('organization_subscriptions', [{
          organization_id: organization.id,
          plan_id: plan.id,
          status: 'trialing',
          current_period_start: now.toISOString(),
          current_period_end: addDays(now, 30),
          trial_ends_at: addDays(now, 14),
          auto_renew: true,
          billing_email: email,
          metadata: { source: 'register' }
        }]);
        subscription = Array.isArray(rows) ? rows[0] : rows;
      }
    } catch {
      subscription = null;
    }
  }

  try {
    await db.insert('registration_requests', [{
      user_id: userId,
      email,
      full_name: fullName,
      phone,
      role,
      plan_code: 'starter_monthly',
      status: 'approved',
      region,
      documents_submitted: false
    }]);
  } catch {
    // Registration requests are audit records; auth success is not blocked.
  }

  if (role === 'vendor' && organization?.id) {
    try {
      await db.insert('vendors', [{
        organization_id: organization.id,
        vendor_type: 'company',
        display_name: organizationName,
        status: 'pending',
        verification_status: 'pending',
        metadata: { source: 'register', region }
      }]);
    } catch {
      // Vendor onboarding can be completed later from the dashboard.
    }
  }

  if (role === 'developer') {
    try {
      await db.insert('developer_proofs', [{ user_id: userId, status: 'pending', skills: [] }]);
    } catch {
      // Developer proof can be submitted later.
    }
  }

  let session = null;
  try {
    session = await db.authToken({ email, password }, 'password');
  } catch {
    session = null;
  }

  return {
    data: {
      user: { id: userId, email: created.email || email },
      profile: { id: userId, display_name: fullName, email, phone, locale: 'ar' },
      organization,
      membership: organization ? { organization_id: organization.id, user_id: userId, role: 'owner', status: 'active' } : null,
      subscription,
      access_token: session?.access_token || null,
      refresh_token: session?.refresh_token || null,
      expires_in: session?.expires_in ?? null
    },
    message: session
      ? 'تم إنشاء الحساب وتسجيل الدخول بنجاح'
      : 'تم إنشاء الحساب، سجّل الدخول للمتابعة'
  };
}

/**
 * POST /api/v1/auth/login
 */
export async function handleLogin(db, req) {
  const body = await readJson(req);
  requireFields(body, ['email', 'password']);
  let session;
  try {
    session = await db.authToken({ email: clean(body.email, 200).toLowerCase(), password: String(body.password) }, 'password');
  } catch (error) {
    throw passwordGrantError(error);
  }
  if (!session?.access_token) fail('تعذر تسجيل الدخول', 502, 'LOGIN_FAILED');

  const context = await handleAuthMe(db, { headers: {} }, session.access_token);
  return {
    data: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      token_type: session.token_type || 'bearer',
      ...context.data
    },
    message: 'تم تسجيل الدخول بنجاح'
  };
}

/**
 * POST /api/v1/auth/refresh
 */
export async function handleRefresh(db, req) {
  const body = await readJson(req);
  requireFields(body, ['refresh_token']);
  let session;
  try {
    session = await db.authToken({ refresh_token: String(body.refresh_token) }, 'refresh_token');
  } catch (error) {
    throw passwordGrantError(error);
  }
  if (!session?.access_token) fail('تعذر تحديث الجلسة', 502, 'REFRESH_FAILED');
  return {
    data: {
      access_token: session.access_token,
      refresh_token: session.refresh_token || String(body.refresh_token),
      expires_in: session.expires_in,
      token_type: session.token_type || 'bearer'
    }
  };
}

/**
 * POST /api/v1/auth/logout
 */
export async function handleLogout(db, req, token) {
  const activeToken = token || authToken(req);
  if (!activeToken) fail('Bearer token is required', 401, 'UNAUTHORIZED');
  try {
    await db.authLogout(activeToken);
  } catch {
    // Local token removal is still the authoritative client-side logout.
  }
  return { data: { success: true }, message: 'تم تسجيل الخروج' };
}

/**
 * POST /api/v1/auth/change-password
 * Verifies the current password, then sets a new one for the signed-in user.
 */
export async function handleChangePassword(db, req, token) {
  const activeToken = token || authToken(req);
  if (!activeToken) fail('Bearer token is required', 401, 'UNAUTHORIZED');

  let authUser;
  try {
    authUser = normalizeUser(await db.authUser(activeToken));
  } catch {
    fail('Session is invalid or expired', 401, 'UNAUTHORIZED');
  }
  if (!authUser?.id || !authUser?.email) fail('Session is invalid or expired', 401, 'UNAUTHORIZED');

  const body = await readJson(req);
  requireFields(body, ['current_password', 'new_password']);
  const current = String(body.current_password);
  const next = String(body.new_password);

  if (next.length < 8) fail('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل', 400, 'VALIDATION_ERROR');
  if (next === current) fail('كلمة المرور الجديدة يجب أن تختلف عن الحالية', 400, 'VALIDATION_ERROR');

  // Verify the current password by re-authenticating before changing it.
  try {
    await db.authToken({ email: authUser.email, password: current }, 'password');
  } catch {
    fail('كلمة المرور الحالية غير صحيحة', 403, 'INVALID_CREDENTIALS');
  }

  try {
    await db.authUpdateUser(activeToken, { password: next });
  } catch (error) {
    throw Object.assign(new Error('تعذر تغيير كلمة المرور، حاول مجددًا'), { status: error.status || 502, code: 'PASSWORD_CHANGE_FAILED' });
  }

  return { data: { success: true }, message: 'تم تغيير كلمة المرور بنجاح' };
}

/**
 * POST /api/v1/auth/forgot-password
 * Sends a Supabase recovery email. Always returns the same response to avoid
 * revealing whether an account exists for the given address.
 */
export async function handleForgotPassword(db, req) {
  const body = await readJson(req);
  requireFields(body, ['email']);
  const email = clean(body.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email)) fail('صيغة البريد الإلكتروني غير صحيحة', 400, 'VALIDATION_ERROR');

  // The recovery link must point at a URL present in the Supabase project's
  // Redirect URLs allow-list. Default to the canonical public API domain that
  // serves /store/reset-password.html (overridable for other environments).
  const resetBase = String(process.env.RESET_BASE_URL || 'https://api.alassli.com').replace(/\/$/, '');
  const redirectTo = `${resetBase}/store/reset-password.html`;

  try {
    await db.authRecover(email, redirectTo);
  } catch (error) {
    // Surface only rate-limit and upstream failures; swallow the rest so the
    // response cannot be used to enumerate accounts.
    if (error.status === 429) fail('تم إرسال طلبات كثيرة، حاول مجددًا بعد قليل.', 429, 'RATE_LIMITED');
    if (error.status >= 500) fail('تعذر إرسال بريد الاستعادة الآن، حاول مجددًا.', 502, 'RECOVER_FAILED');
  }

  return {
    data: { success: true },
    message: 'إذا كان هناك حساب مسجّل بهذا البريد، فستصلك رسالة استعادة خلال دقائق.'
  };
}

/**
 * POST /api/v1/auth/reset-password
 * Sets a new password using the recovery session token carried by the reset
 * link (implicit flow). The token is verified before the password is changed.
 */
export async function handleResetPassword(db, req, token) {
  const activeToken = token || authToken(req);
  if (!activeToken) fail('Bearer token is required', 401, 'UNAUTHORIZED');

  const body = await readJson(req);
  requireFields(body, ['new_password']);
  const next = String(body.new_password);
  if (next.length < 8) fail('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل', 400, 'VALIDATION_ERROR');

  try {
    await db.authUser(activeToken);
  } catch {
    fail('رابط الاستعادة غير صالح أو منتهي الصلاحية', 401, 'INVALID_RECOVERY');
  }

  try {
    await db.authUpdateUser(activeToken, { password: next });
  } catch (error) {
    throw Object.assign(new Error('تعذر تعيين كلمة المرور الجديدة'), { status: error.status || 502, code: 'RESET_FAILED' });
  }

  return { data: { success: true }, message: 'تم تعيين كلمة المرور الجديدة بنجاح' };
}
