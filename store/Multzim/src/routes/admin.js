/**
 * Admin API Routes — Multi-tenancy & Platform Operations
 * Mounted at /api/v1/admin
 * Requires platform staff role (platform_owner, platform_admin, operations)
 */

import { URL } from 'node:url';
import { SupabaseRestError } from '../adapters/supabase-rest.js';
import { getEncryptionService, encryptExternalCredential, decryptExternalCredential, logEncryptionAction } from '../crypto/encryption.js';
import { getScheduler, createJobRoutes } from '../jobs/scheduler.js';

/**
 * Check if the authenticated user has platform staff role
 * Uses the JWT token to call the database function is_platform_staff()
 */
export async function requirePlatformStaff(db, token) {
  if (!token) {
    throw Object.assign(new Error('Bearer token is required'), { status: 401, code: 'UNAUTHORIZED' });
  }
  try {
    const result = await db.rpc('is_platform_staff', {}, { token });
    const isStaff = Array.isArray(result) ? result[0] : result;
    if (!isStaff) {
      throw Object.assign(new Error('Platform staff access required'), { status: 403, code: 'FORBIDDEN' });
    }
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
    throw Object.assign(new Error('Authorization check failed'), { status: 500, code: 'AUTH_CHECK_FAILED' });
  }
}

/**
 * Parse and validate query parameters for pagination
 */
function parsePagination(url) {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 50), 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
  return { limit, offset };
}

/**
 * Build where clause from query params for org_health_overview
 */
function buildOrgFilters(url) {
  const filters = [];
  const status = url.searchParams.get('subscription_status');
  if (status) filters.push(`subscription_status = '${status}'`);
  
  const planTier = url.searchParams.get('plan_tier');
  if (planTier) filters.push(`plan_tier = '${planTier}'`);
  
  const search = url.searchParams.get('search');
  if (search) {
    // Sanitize for ILIKE
    const safe = search.replace(/'/g, "''");
    filters.push(`(organization_name ILIKE '%${safe}%' OR organization_id::text ILIKE '%${safe}%')`);
  }
  
  return filters.length > 0 ? filters.join(' AND ') : null;
}

/**
 * Admin Routes Handler
 */
export async function handleAdminRoutes(req, res, db, path, method, token) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  
  // All admin routes require platform staff
  await requirePlatformStaff(db, token);

  // ============================================================
  // ORGANIZATIONS & SUBSCRIPTIONS
  // ============================================================

  // GET /api/v1/admin/organizations — List all organizations with health overview
  if (method === 'GET' && path === '/api/v1/admin/organizations') {
    const { limit, offset } = parsePagination(url);
    const where = buildOrgFilters(url);
    
    let query = {
      select: '*',
      limit,
      offset,
      order: `CASE subscription_status WHEN 'past_due' THEN 1 WHEN 'trialing' THEN 2 ELSE 3 END, current_period_end.asc`
    };
    
    if (where) query.where = where;
    
    const data = await db.select('org_health_overview', query, { token });
    return { data, meta: { limit, offset, filters: { subscription_status: url.searchParams.get('subscription_status'), plan_tier: url.searchParams.get('plan_tier'), search: url.searchParams.get('search') } } };
  }

  // GET /api/v1/admin/organizations/:id — Get single organization detail
  if (method === 'GET' && path.match(/^\/api\/v1\/admin\/organizations\/([0-9a-f-]+)$/i)) {
    const orgId = path.match(/^\/api\/v1\/admin\/organizations\/([0-9a-f-]+)$/i)[1];
    
    // Get organization health
    const health = await db.select('org_health_overview', { 
      select: '*', 
      organization_id: `eq.${orgId}` 
    }, { token });
    
    if (!health || health.length === 0) {
      throw Object.assign(new Error('Organization not found'), { status: 404, code: 'NOT_FOUND' });
    }
    
    // Get subscription details
    const subscription = await db.select('organization_subscriptions', {
      select: '*, subscription_plans(*)',
      organization_id: `eq.${orgId}`
    }, { token });
    
    // Get recent invoices
    const invoices = await db.select('invoices', {
      select: '*, invoice_items(*)',
      organization_id: `eq.${orgId}`,
      limit: 10,
      order: 'issued_at.desc'
    }, { token });
    
    // Get members
    const members = await db.select('organization_members', {
      select: '*, profiles(id, display_name, email, locale)',
      organization_id: `eq.${orgId}`,
      order: 'role.desc, created_at.asc'
    }, { token });
    
    // Get vendors
    const vendors = await db.select('vendors', {
      select: '*, vendor_onboarding(current_step, kyc_status, progress_pct:vendor_onboarding_progress.progress_pct)',
      organization_id: `eq.${orgId}`
    }, { token });
    
    return { 
      data: { 
        organization: health[0],
        subscription: subscription[0] || null,
        invoices,
        members,
        vendors
      } 
    };
  }

  // POST /api/v1/admin/organizations/:id/subscription/change-plan
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/organizations\/([0-9a-f-]+)\/subscription\/change-plan$/i)) {
    const orgId = path.match(/^\/api\/v1\/admin\/organizations\/([0-9a-f-]+)\/subscription\/change-plan$/i)[1];
    const body = await readJson(req);
    
    const { plan_id, prorate = true, reason } = body;
    if (!plan_id) throw Object.assign(new Error('plan_id is required'), { status: 400 });
    if (!reason || reason.trim().length < 5) throw Object.assign(new Error('reason is required (min 5 chars)'), { status: 400 });
    
    // Validate plan exists
    const plan = await db.select('subscription_plans', { select: 'id,code', id: `eq.${plan_id}` }, { token });
    if (!plan || plan.length === 0) throw Object.assign(new Error('Plan not found'), { status: 404 });
    
    const result = await db.rpc('change_org_plan', {
      p_organization_id: orgId,
      p_new_plan_id: plan_id,
      p_prorate: prorate,
      p_reason: reason
    }, { token });
    
    return { data: result, message: 'Subscription plan changed successfully' };
  }

  // POST /api/v1/admin/organizations/:id/subscription/cancel
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/organizations\/([0-9a-f-]+)\/subscription\/cancel$/i)) {
    const orgId = path.match(/^\/api\/v1\/admin\/organizations\/([0-9a-f-]+)\/subscription\/cancel$/i)[1];
    const body = await readJson(req);
    
    const { reason, immediate = false } = body;
    if (!reason || reason.trim().length < 5) throw Object.assign(new Error('reason is required (min 5 chars)'), { status: 400 });
    
    // Get subscription for audit
    const sub = await db.select('organization_subscriptions', { select: 'id,plan_id,status', organization_id: `eq.${orgId}` }, { token });
    if (!sub || sub.length === 0) throw Object.assign(new Error('Subscription not found'), { status: 404 });
    
    const subscription = sub[0];
    if (subscription.status === 'cancelled' || subscription.status === 'expired') {
      throw Object.assign(new Error('Subscription already cancelled'), { status: 409 });
    }
    
    const now = new Date().toISOString();
    const updateData = {
      status: immediate ? 'cancelled' : 'cancelled', // Both paths set cancelled; immediate affects period_end
      cancelled_at: now,
      ...(immediate ? { ended_at: now, current_period_end: now } : {}),
      updated_at: now
    };
    
    await db.update('organization_subscriptions', { organization_id: `eq.${orgId}` }, updateData, { token });
    
    // Record admin action
    await db.rpc('record_admin_action', {
      p_action: 'cancel_subscription',
      p_target_type: 'subscription',
      p_target_id: subscription.id,
      p_reason: reason,
      p_before_state: { status: subscription.status, plan_id: subscription.plan_id },
      p_after_state: { status: updateData.status, immediate }
    }, { token });
    
    return { data: { success: true, immediate }, message: immediate ? 'Subscription cancelled immediately' : 'Subscription will cancel at period end' };
  }

  // ============================================================
  // VENDOR MANAGEMENT (KYC, Status)
  // ============================================================

  // GET /api/v1/admin/vendors — List vendors with filters
  if (method === 'GET' && path === '/api/v1/admin/vendors') {
    const { limit, offset } = parsePagination(url);
    
    let query = {
      select: '*, vendor_onboarding(current_step, kyc_status, kyc_submitted_at, kyc_reviewed_at, progress_pct:vendor_onboarding_progress.progress_pct)',
      limit,
      offset,
      order: 'created_at.desc'
    };
    
    const status = url.searchParams.get('status');
    if (status) query.status = `eq.${status}`;
    
    const kycStatus = url.searchParams.get('kyc_status');
    if (kycStatus) {
      // Need to filter via vendor_onboarding join - use raw query or separate fetch
      // For now, fetch all and filter in memory (acceptable for admin with reasonable limits)
    }
    
    const orgId = url.searchParams.get('organization_id');
    if (orgId) query.organization_id = `eq.${orgId}`;
    
    const data = await db.select('vendors', query, { token });
    
    // If kyc_status filter provided, filter in memory
    let filtered = data;
    if (kycStatus) {
      filtered = data.filter(v => v.vendor_onboarding?.[0]?.kyc_status === kycStatus);
    }
    
    return { data: filtered, meta: { limit, offset, filters: { status, kyc_status: kycStatus, organization_id: orgId } } };
  }

  // GET /api/v1/admin/vendors/:id — Get vendor detail with onboarding
  if (method === 'GET' && path.match(/^\/api\/v1\/admin\/vendors\/([0-9a-f-]+)$/i)) {
    const vendorId = path.match(/^\/api\/v1\/admin\/vendors\/([0-9a-f-]+)$/i)[1];
    
    const vendor = await db.select('vendors', { 
      select: '*, vendor_onboarding(*), vendor_stores(*)',
      id: `eq.${vendorId}`
    }, { token });
    
    if (!vendor || vendor.length === 0) {
      throw Object.assign(new Error('Vendor not found'), { status: 404, code: 'NOT_FOUND' });
    }
    
    // Get products/services count
    const products = await db.select('products', { select: 'id,status', vendor_id: `eq.${vendorId}` }, { token });
    const services = await db.select('services', { select: 'id,status', vendor_id: `eq.${vendorId}` }, { token });
    
    return { 
      data: { 
        ...vendor[0],
        stats: {
          products_total: products.length,
          products_published: products.filter(p => p.status === 'published').length,
          services_total: services.length,
          services_published: services.filter(s => s.status === 'published').length
        }
      } 
    };
  }

  // POST /api/v1/admin/vendors/:id/kyc/review — Approve or reject KYC
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/vendors\/([0-9a-f-]+)\/kyc\/review$/i)) {
    const vendorId = path.match(/^\/api\/v1\/admin\/vendors\/([0-9a-f-]+)\/kyc\/review$/i)[1];
    const body = await readJson(req);
    
    const { approve, reason } = body;
    if (typeof approve !== 'boolean') throw Object.assign(new Error('approve (boolean) is required'), { status: 400 });
    if (!reason || reason.trim().length < 5) throw Object.assign(new Error('reason is required (min 5 chars)'), { status: 400 });
    
    const result = await db.rpc('review_vendor_kyc', {
      p_vendor_id: vendorId,
      p_approve: approve,
      p_reason: reason
    }, { token });
    
    return { data: result, message: approve ? 'KYC approved - vendor can proceed to bank details' : 'KYC rejected' };
  }

  // POST /api/v1/admin/vendors/:id/status — Set vendor status (suspend/activate/offboard)
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/vendors\/([0-9a-f-]+)\/status$/i)) {
    const vendorId = path.match(/^\/api\/v1\/admin\/vendors\/([0-9a-f-]+)\/status$/i)[1];
    const body = await readJson(req);
    
    const { status, reason } = body;
    const validStatuses = ['pending', 'under_review', 'approved', 'rejected', 'suspended', 'offboarded'];
    if (!validStatuses.includes(status)) throw Object.assign(new Error(`Invalid status. Must be one of: ${validStatuses.join(', ')}`), { status: 400 });
    if (!reason || reason.trim().length < 5) throw Object.assign(new Error('reason is required (min 5 chars)'), { status: 400 });
    
    // Prevent invalid transitions
    const vendor = await db.select('vendors', { select: 'id,status', id: `eq.${vendorId}` }, { token });
    if (!vendor || vendor.length === 0) throw Object.assign(new Error('Vendor not found'), { status: 404 });
    
    const oldStatus = vendor[0].status;
    if (oldStatus === status) throw Object.assign(new Error('Vendor already has this status'), { status: 409 });
    
    const result = await db.rpc('set_vendor_status', {
      p_vendor_id: vendorId,
      p_new_status: status,
      p_reason: reason
    }, { token });
    
    return { data: result, message: `Vendor status changed from ${oldStatus} to ${status}` };
  }

  // ============================================================
  // INVOICES & BILLING
  // ============================================================

  // GET /api/v1/admin/invoices — List invoices with filters
  if (method === 'GET' && path === '/api/v1/admin/invoices') {
    const { limit, offset } = parsePagination(url);
    
    let query = {
      select: '*, organization_subscriptions!inner(organization_id, organizations!inner(name))',
      limit,
      offset,
      order: 'issued_at.desc'
    };
    
    const status = url.searchParams.get('status');
    if (status) query.status = `eq.${status}`;
    
    const orgId = url.searchParams.get('organization_id');
    if (orgId) query['organization_subscriptions.organization_id'] = `eq.${orgId}`;
    
    const fromDate = url.searchParams.get('from');
    if (fromDate) query.issued_at = `gte.${fromDate}`;
    
    const toDate = url.searchParams.get('to');
    if (toDate) query.issued_at = `${query.issued_at || ''},lte.${toDate}`.replace(/^,/, '');
    
    const data = await db.select('invoices', query, { token });
    return { data, meta: { limit, offset } };
  }

  // GET /api/v1/admin/invoices/:id — Get invoice with line items
  if (method === 'GET' && path.match(/^\/api\/v1\/admin\/invoices\/([0-9a-f-]+)$/i)) {
    const invoiceId = path.match(/^\/api\/v1\/admin\/invoices\/([0-9a-f-]+)$/i)[1];
    
    const invoice = await db.select('invoices', { select: '*', id: `eq.${invoiceId}` }, { token });
    if (!invoice || invoice.length === 0) throw Object.assign(new Error('Invoice not found'), { status: 404 });
    
    const items = await db.select('invoice_items', { select: '*', invoice_id: `eq.${invoiceId}`, order: 'sort_order.asc' }, { token });
    
    return { data: { ...invoice[0], items } };
  }

  // POST /api/v1/admin/invoices/:id/mark-paid — Manually mark invoice as paid (for bank transfers)
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/invoices\/([0-9a-f-]+)\/mark-paid$/i)) {
    const invoiceId = path.match(/^\/api\/v1\/admin\/invoices\/([0-9a-f-]+)\/mark-paid$/i)[1];
    const body = await readJson(req);
    
    const { payment_method_id, payment_provider, payment_reference, reason } = body;
    if (!reason || reason.trim().length < 5) throw Object.assign(new Error('reason is required (min 5 chars)'), { status: 400 });
    
    const invoice = await db.select('invoices', { select: '*', id: `eq.${invoiceId}` }, { token });
    if (!invoice || invoice.length === 0) throw Object.assign(new Error('Invoice not found'), { status: 404 });
    
    const inv = invoice[0];
    if (inv.status === 'paid') throw Object.assign(new Error('Invoice already paid'), { status: 409 });
    if (inv.status === 'void') throw Object.assign(new Error('Cannot pay voided invoice'), { status: 409 });
    
    const now = new Date().toISOString();
    await db.update('invoices', { id: `eq.${invoiceId}` }, {
      status: 'paid',
      amount_paid_minor: inv.total_minor,
      amount_due_minor: 0,
      paid_at: now,
      payment_method_id,
      payment_provider,
      payment_provider_invoice_id: payment_reference,
      updated_at: now
    }, { token });
    
    // Record admin action
    await db.rpc('record_admin_action', {
      p_action: 'mark_invoice_paid',
      p_target_type: 'invoice',
      p_target_id: invoiceId,
      p_reason: reason,
      p_before_state: { status: inv.status, amount_due_minor: inv.amount_due_minor },
      p_after_state: { status: 'paid', amount_due_minor: 0, payment_method_id, payment_provider, payment_reference }
    }, { token });
    
    return { data: { success: true }, message: 'Invoice marked as paid' };
  }

  // ============================================================
  // REPORTS & ANALYTICS
  // ============================================================

  // GET /api/v1/admin/reports/platform-metrics — Platform-wide metrics
  if (method === 'GET' && path === '/api/v1/admin/reports/platform-metrics') {
    const data = await db.select('platform_metrics', { select: '*' }, { token });
    return { data: data[0] || {} };
  }

  // GET /api/v1/admin/reports/mrr — MRR breakdown
  if (method === 'GET' && path === '/api/v1/admin/reports/mrr') {
    const data = await db.select('mrr_breakdown', { select: '*', order: 'tier.asc,billing_interval.asc' }, { token });
    
    const totalMrr = data.reduce((sum, row) => sum + Number(row.mrr_minor || 0), 0);
    const byTier = data.reduce((acc, row) => {
      const tier = row.tier;
      if (!acc[tier]) acc[tier] = { tier, subscription_count: 0, mrr_minor: 0 };
      acc[tier].subscription_count += Number(row.subscription_count || 0);
      acc[tier].mrr_minor += Number(row.mrr_minor || 0);
      return acc;
    }, {});
    
    return { 
      data: { 
        total_mrr_minor: totalMrr,
        by_tier: Object.values(byTier),
        breakdown: data,
        currency: 'SAR'
      } 
    };
  }

  // GET /api/v1/admin/reports/org-health — Organization health (alias for organizations list with filters)
  if (method === 'GET' && path === '/api/v1/admin/reports/org-health') {
    // Same as organizations list but with different default ordering
    const { limit, offset } = parsePagination(url);
    const where = buildOrgFilters(url);
    
    let query = {
      select: '*',
      limit,
      offset,
      order: 'organization_name.asc'
    };
    
    if (where) query.where = where;
    
    const data = await db.select('org_health_overview', query, { token });
    return { data, meta: { limit, offset } };
  }

  // GET /api/v1/admin/reports/vendor-onboarding — Vendor onboarding pipeline
  if (method === 'GET' && path === '/api/v1/admin/reports/vendor-onboarding') {
    const data = await db.select('vendor_onboarding_progress', { select: '*', order: 'progress_pct.asc,kyc_submitted_at.asc' }, { token });
    
    // Group by step
    const byStep = data.reduce((acc, v) => {
      const step = v.current_step || 'unknown';
      if (!acc[step]) acc[step] = { step, count: 0, vendors: [] };
      acc[step].count++;
      acc[step].vendors.push({ vendor_id: v.vendor_id, display_name: v.display_name, kyc_status: v.kyc_status, progress_pct: v.progress_pct });
      return acc;
    }, {});
    
    return { 
      data: { 
        total: data.length,
        by_step: Object.values(byStep),
        pipeline: data
      } 
    };
  }

  // ============================================================
  // ADMIN AUDIT LOG
  // ============================================================

  // GET /api/v1/admin/audit-log — Platform staff action log
  if (method === 'GET' && path === '/api/v1/admin/audit-log') {
    const { limit, offset } = parsePagination(url);
    
    let query = {
      select: '*, profiles!actor_id(display_name, email)',
      limit,
      offset,
      order: 'created_at.desc'
    };
    
    const action = url.searchParams.get('action');
    if (action) query.action = `eq.${action}`;
    
    const targetType = url.searchParams.get('target_type');
    if (targetType) query.target_type = `eq.${targetType}`;
    
    const actorId = url.searchParams.get('actor_id');
    if (actorId) query.actor_id = `eq.${actorId}`;
    
    const fromDate = url.searchParams.get('from');
    if (fromDate) query.created_at = `gte.${fromDate}`;
    
    const toDate = url.searchParams.get('to');
    if (toDate) query.created_at = `${query.created_at || ''},lte.${toDate}`.replace(/^,/, '');
    
    const data = await db.select('admin_actions', query, { token });
    return { data, meta: { limit, offset } };
  }

  // ============================================================
  // IMPERSONATION (for support)
  // ============================================================

  // POST /api/v1/admin/impersonate — Start impersonation session
  if (method === 'POST' && path === '/api/v1/admin/impersonate') {
    const body = await readJson(req);
    
    const { target_user_id, target_organization_id, reason, duration_minutes = 30 } = body;
    if (!target_user_id) throw Object.assign(new Error('target_user_id is required'), { status: 400 });
    if (!reason || reason.trim().length < 10) throw Object.assign(new Error('reason is required (min 10 chars)'), { status: 400 });
    if (duration_minutes < 5 || duration_minutes > 240) throw Object.assign(new Error('duration_minutes must be between 5 and 240'), { status: 400 });
    
    const now = new Date();
    const expiresAt = new Date(now.getTime() + duration_minutes * 60 * 1000);
    
    // Check target user exists
    const user = await db.select('profiles', { select: 'id,display_name', id: `eq.${target_user_id}` }, { token });
    if (!user || user.length === 0) throw Object.assign(new Error('Target user not found'), { status: 404 });
    
    // Check organization access if provided
    if (target_organization_id) {
      const membership = await db.select('organization_members', { select: 'id', organization_id: `eq.${target_organization_id}`, user_id: `eq.${target_user_id}`, status: `eq.active` }, { token });
      if (!membership || membership.length === 0) throw Object.assign(new Error('User is not an active member of the specified organization'), { status: 400 });
    }
    
    const result = await db.insert('impersonation_sessions', {
      admin_id: 'current_user', // Will be filled by RLS/auth context
      target_user_id,
      target_organization_id,
      reason,
      started_at: now.toISOString(),
      expires_at: expiresAt.toISOString()
    }, { token, returning: 'representation' });
    
    // Record admin action
    await db.rpc('record_admin_action', {
      p_action: 'impersonate',
      p_target_type: 'user',
      p_target_id: target_user_id,
      p_reason: reason,
      p_before_state: null,
      p_after_state: { session_id: result[0]?.id, duration_minutes, target_organization_id }
    }, { token });
    
    return { 
      data: result[0], 
      message: `Impersonation session started for ${duration_minutes} minutes. Use the session token to make requests as the target user.` 
    };
  }

  // POST /api/v1/admin/impersonation/:id/end — End impersonation session
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/impersonation\/([0-9a-f-]+)\/end$/i)) {
    const sessionId = path.match(/^\/api\/v1\/admin\/impersonation\/([0-9a-f-]+)\/end$/i)[1];
    
    const session = await db.select('impersonation_sessions', { select: '*', id: `eq.${sessionId}` }, { token });
    if (!session || session.length === 0) throw Object.assign(new Error('Session not found'), { status: 404 });
    
    if (session[0].ended_at) throw Object.assign(new Error('Session already ended'), { status: 409 });
    
    await db.update('impersonation_sessions', { id: `eq.${sessionId}` }, {
      ended_at: new Date().toISOString()
    }, { token });
    
    await db.rpc('record_admin_action', {
      p_action: 'end_impersonation',
      p_target_type: 'impersonation_session',
      p_target_id: sessionId,
      p_reason: 'Session ended by admin',
      p_before_state: { ended_at: null },
      p_after_state: { ended_at: new Date().toISOString() }
    }, { token });
    
    return { data: { success: true }, message: 'Impersonation session ended' };
  }

  // GET /api/v1/admin/impersonation/active — List active impersonation sessions
  if (method === 'GET' && path === '/api/v1/admin/impersonation/active') {
    const data = await db.select('impersonation_sessions', { 
      select: '*, admin:profiles!admin_id(display_name), target:profiles!target_user_id(display_name), org:organizations!target_organization_id(name)',
      ended_at: 'is.null',
      order: 'started_at.desc'
    }, { token });
    return { data };
  }

  // ============================================================
  // SUBSCRIPTION PLANS CATALOG
  // ============================================================

  // GET /api/v1/admin/plans — List all subscription plans
  if (method === 'GET' && path === '/api/v1/admin/plans') {
    const data = await db.select('subscription_plans', { 
      select: '*', 
      order: 'tier.asc,billing_interval.asc,sort_order.asc' 
    }, { token });
    return { data };
  }

  // POST /api/v1/admin/plans — Create new plan (platform_owner only ideally)
  if (method === 'POST' && path === '/api/v1/admin/plans') {
    const body = await readJson(req);
    
    const required = ['code', 'name_ar', 'tier', 'billing_interval', 'price_minor'];
    for (const field of required) {
      if (!body[field]) throw Object.assign(new Error(`${field} is required`), { status: 400 });
    }
    
    const validTiers = ['starter', 'growth', 'professional', 'enterprise', 'custom'];
    const validIntervals = ['monthly', 'quarterly', 'yearly'];
    
    if (!validTiers.includes(body.tier)) throw Object.assign(new Error(`Invalid tier. Must be one of: ${validTiers.join(', ')}`), { status: 400 });
    if (!validIntervals.includes(body.billing_interval)) throw Object.assign(new Error(`Invalid billing_interval. Must be one of: ${validIntervals.join(', ')}`), { status: 400 });
    
    const planData = {
      code: body.code,
      name_ar: body.name_ar,
      name_en: body.name_en,
      tier: body.tier,
      billing_interval: body.billing_interval,
      price_minor: Number(body.price_minor),
      currency: 'SAR',
      trial_days: Number(body.trial_days || 0),
      max_products_published: body.max_products_published ?? null,
      max_services_published: body.max_services_published ?? null,
      max_storage_gb: body.max_storage_gb ?? null,
      max_bandwidth_gb: body.max_bandwidth_gb ?? null,
      max_api_calls_per_month: body.max_api_calls_per_month ?? null,
      max_staff_seats: body.max_staff_seats ?? null,
      max_vendor_stores: body.max_vendor_stores ?? null,
      max_monthly_orders: body.max_monthly_orders ?? null,
      max_monthly_revenue_minor: body.max_monthly_revenue_minor ?? null,
      features: body.features || {},
      is_active: body.is_active !== false,
      is_public: body.is_public !== false,
      sort_order: Number(body.sort_order || 0),
      metadata: body.metadata || {}
    };
    
    const result = await db.insert('subscription_plans', planData, { token, returning: 'representation' });
    return { data: result[0], message: 'Plan created successfully' };
  }

  // PATCH /api/v1/admin/plans/:id — Update plan
  if (method === 'PATCH' && path.match(/^\/api\/v1\/admin\/plans\/([0-9a-f-]+)$/i)) {
    const planId = path.match(/^\/api\/v1\/admin\/plans\/([0-9a-f-]+)$/i)[1];
    const body = await readJson(req);
    
    // Don't allow changing code/tier/billing_interval after creation (would break existing subscriptions)
    const { code, tier, billing_interval, ...updates } = body;
    
    const allowedFields = ['name_ar', 'name_en', 'price_minor', 'trial_days', 'max_products_published', 
      'max_services_published', 'max_storage_gb', 'max_bandwidth_gb', 'max_api_calls_per_month',
      'max_staff_seats', 'max_vendor_stores', 'max_monthly_orders', 'max_monthly_revenue_minor',
      'features', 'is_active', 'is_public', 'sort_order', 'metadata'];
    
    const filtered = {};
    for (const key of allowedFields) {
      if (key in updates) filtered[key] = updates[key];
    }
    
    if (Object.keys(filtered).length === 0) throw Object.assign(new Error('No valid fields to update'), { status: 400 });
    
    const result = await db.update('subscription_plans', { id: `eq.${planId}` }, filtered, { token, returning: 'representation' });
    if (!result || result.length === 0) throw Object.assign(new Error('Plan not found'), { status: 404 });
    
    return { data: result[0], message: 'Plan updated successfully' };
  }

  // ============================================================
  // ENCRYPTION MANAGEMENT
  // ============================================================

  // GET /api/v1/admin/encryption/keys — List encryption keys
  if (method === 'GET' && path === '/api/v1/admin/encryption/keys') {
    const data = await db.select('encryption_keys', {
      select: 'id,key_id,key_purpose,algorithm,status,created_at,retired_at,rotated_from,metadata',
      order: 'key_purpose.asc,key_id.asc'
    }, { token });
    return { data };
  }

  // POST /api/v1/admin/encryption/keys — Create new encryption key (DEK)
  if (method === 'POST' && path === '/api/v1/admin/encryption/keys') {
    const body = await readJson(req);
    const { key_id, key_purpose, metadata = {} } = body;
    
    if (!key_id || !key_purpose) throw Object.assign(new Error('key_id and key_purpose are required'), { status: 400 });
    
    const validPurposes = ['iban', 'api_key', 'webhook_secret', 'pii', 'custom'];
    if (!validPurposes.includes(key_purpose)) throw Object.assign(new Error(`Invalid key_purpose. Must be one of: ${validPurposes.join(', ')}`), { status: 400 });
    
    // Check if key_id already exists
    const existing = await db.select('encryption_keys', { select: 'id', key_id: `eq.${key_id}` }, { token });
    if (existing && existing.length > 0) throw Object.assign(new Error('Key ID already exists'), { status: 409 });
    
    // Initialize encryption service
    const masterKey = process.env.MASTER_KEY;
    if (!masterKey) throw Object.assign(new Error('MASTER_KEY not configured on server'), { status: 500 });
    
    const encryptionService = getEncryptionService(masterKey, db);
    const dek = await encryptionService.createDEK(key_id, key_purpose, metadata);
    
    await logEncryptionAction(db, 'rotate_key', key_id, key_purpose, {
      actorId: 'current_user',
      success: true
    }, { token });
    
    return { data: { key_id, key_purpose, created: true }, message: 'Encryption key created successfully' };
  }

  // POST /api/v1/admin/encryption/keys/:keyId/rotate — Rotate encryption key
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/encryption\/keys\/([a-z0-9_-]+)\/rotate$/i)) {
    const keyId = path.match(/^\/api\/v1\/admin\/encryption\/keys\/([a-z0-9_-]+)\/rotate$/i)[1];
    const body = await readJson(req);
    const { key_purpose, metadata = {} } = body;
    
    if (!key_purpose) throw Object.assign(new Error('key_purpose is required'), { status: 400 });
    
    const masterKey = process.env.MASTER_KEY;
    if (!masterKey) throw Object.assign(new Error('MASTER_KEY not configured on server'), { status: 500 });
    
    const encryptionService = getEncryptionService(masterKey, db);
    const { newKeyId, dek } = await encryptionService.rotateDEK(keyId, key_purpose, metadata);
    
    await logEncryptionAction(db, 'rotate_key', newKeyId, key_purpose, {
      actorId: 'current_user',
      success: true
    }, { token });
    
    return { data: { old_key_id: keyId, new_key_id: newKeyId }, message: 'Key rotated successfully. Update application to use new key ID.' };
  }

  // GET /api/v1/admin/encryption/audit — Encryption audit log
  if (method === 'GET' && path === '/api/v1/admin/encryption/audit') {
    const { limit, offset } = parsePagination(url);
    
    let query = {
      select: '*',
      limit,
      offset,
      order: 'created_at.desc'
    };
    
    const action = url.searchParams.get('action');
    if (action) query.action = `eq.${action}`;
    
    const keyId = url.searchParams.get('key_id');
    if (keyId) query.key_id = `eq.${keyId}`;
    
    const keyPurpose = url.searchParams.get('key_purpose');
    if (keyPurpose) query.key_purpose = `eq.${keyPurpose}`;
    
    const fromDate = url.searchParams.get('from');
    if (fromDate) query.created_at = `gte.${fromDate}`;
    
    const toDate = url.searchParams.get('to');
    if (toDate) query.created_at = `${query.created_at || ''},lte.${toDate}`.replace(/^,/, '');
    
    const data = await db.select('encryption_audit_log', query, { token });
    return { data, meta: { limit, offset } };
  }

  // POST /api/v1/admin/encryption/decrypt-test — Test decryption (for verification)
  if (method === 'POST' && path === '/api/v1/admin/encryption/decrypt-test') {
    const body = await readJson(req);
    const { key_id, encrypted_value } = body;
    
    if (!key_id || !encrypted_value) throw Object.assign(new Error('key_id and encrypted_value are required'), { status: 400 });
    
    const masterKey = process.env.MASTER_KEY;
    if (!masterKey) throw Object.assign(new Error('MASTER_KEY not configured on server'), { status: 500 });
    
    const encryptionService = getEncryptionService(masterKey, db);
    const plaintext = await encryptionService.decrypt(key_id, encrypted_value);
    
    await logEncryptionAction(db, 'decrypt', key_id, 'test', {
      actorId: 'current_user',
      success: true
    }, { token });
    
    return { data: { decrypted: plaintext }, message: 'Decryption successful' };
  }

  // EXTERNAL CREDENTIALS MANAGEMENT
  
  // GET /api/v1/admin/external-credentials — List external credentials
  if (method === 'GET' && path === '/api/v1/admin/external-credentials') {
    const { limit, offset } = parsePagination(url);
    
    let query = {
      select: 'id,organization_id,vendor_id,service_name,credential_type,key_id,description,is_active,expires_at,last_used_at,created_at',
      limit,
      offset,
      order: 'created_at.desc'
    };
    
    const orgId = url.searchParams.get('organization_id');
    if (orgId) query.organization_id = `eq.${orgId}`;
    
    const vendorId = url.searchParams.get('vendor_id');
    if (vendorId) query.vendor_id = `eq.${vendorId}`;
    
    const service = url.searchParams.get('service_name');
    if (service) query.service_name = `eq.${service}`;
    
    const data = await db.select('external_credentials', query, { token });
    return { data, meta: { limit, offset } };
  }

  // POST /api/v1/admin/external-credentials — Store encrypted credential
  if (method === 'POST' && path === '/api/v1/admin/external-credentials') {
    const body = await readJson(req);
    const { organization_id, vendor_id, service_name, credential_type, credential_value, metadata = {}, description } = body;
    
    if (!service_name || !credential_type || !credential_value) throw Object.assign(new Error('service_name, credential_type, and credential_value are required'), { status: 400 });
    if (!organization_id && !vendor_id) throw Object.assign(new Error('Either organization_id or vendor_id is required'), { status: 400 });
    
    const validTypes = ['api_key', 'webhook_secret', 'client_secret', 'private_key', 'certificate'];
    if (!validTypes.includes(credential_type)) throw Object.assign(new Error(`Invalid credential_type. Must be one of: ${validTypes.join(', ')}`), { status: 400 });
    
    const masterKey = process.env.MASTER_KEY;
    if (!masterKey) throw Object.assign(new Error('MASTER_KEY not configured on server'), { status: 500 });
    
    const encryptionService = getEncryptionService(masterKey, db);
    const credential = await encryptExternalCredential(encryptionService, organization_id, vendor_id, service_name, credential_type, credential_value, metadata);
    credential.description = description;
    credential.created_by = 'current_user'; // Will be filled by RLS
    
    const result = await db.insert('external_credentials', credential, { token, returning: 'representation' });
    
    await logEncryptionAction(db, 'encrypt', credential.key_id, credential_type, {
      actorId: 'current_user',
      targetType: 'external_credential',
      targetId: result[0].id,
      success: true
    }, { token });
    
    return { data: result[0], message: 'Credential stored encrypted' };
  }

  // GET /api/v1/admin/external-credentials/:id/decrypt — Decrypt credential (audited)
  if (method === 'GET' && path.match(/^\/api\/v1\/admin\/external-credentials\/([0-9a-f-]+)\/decrypt$/i)) {
    const credentialId = path.match(/^\/api\/v1\/admin\/external-credentials\/([0-9a-f-]+)\/decrypt$/i)[1];
    
    const cred = await db.select('external_credentials', { select: '*', id: `eq.${credentialId}` }, { token });
    if (!cred || cred.length === 0) throw Object.assign(new Error('Credential not found'), { status: 404 });
    
    const credential = cred[0];
    
    const masterKey = process.env.MASTER_KEY;
    if (!masterKey) throw Object.assign(new Error('MASTER_KEY not configured on server'), { status: 500 });
    
    const encryptionService = getEncryptionService(masterKey, db);
    const decrypted = await decryptExternalCredential(encryptionService, credential);
    
    // Update last_used_at
    await db.update('external_credentials', { id: `eq.${credentialId}` }, { last_used_at: new Date().toISOString() }, { token });
    
    await logEncryptionAction(db, 'access_credential', credential.key_id, credential.credential_type, {
      actorId: 'current_user',
      targetType: 'external_credential',
      targetId: credentialId,
      success: true
    }, { token });
    
    // Return only decrypted value (not the encrypted one)
    return { data: { 
      id: credential.id,
      service_name: credential.service_name,
      credential_type: credential.credential_type,
      decrypted_value: decrypted.decrypted_value,
      decrypted_metadata: decrypted.decrypted_metadata
    }};
  }

  // PATCH /api/v1/admin/external-credentials/:id — Update credential metadata (not value)
  if (method === 'PATCH' && path.match(/^\/api\/v1\/admin\/external-credentials\/([0-9a-f-]+)$/i)) {
    const credentialId = path.match(/^\/api\/v1\/admin\/external-credentials\/([0-9a-f-]+)$/i)[1];
    const body = await readJson(req);
    
    const allowedFields = ['description', 'is_active', 'expires_at'];
    const updates = {};
    for (const key of allowedFields) {
      if (key in body) updates[key] = body[key];
    }
    
    if (Object.keys(updates).length === 0) throw Object.assign(new Error('No valid fields to update'), { status: 400 });
    
    const result = await db.update('external_credentials', { id: `eq.${credentialId}` }, updates, { token, returning: 'representation' });
    if (!result || result.length === 0) throw Object.assign(new Error('Credential not found'), { status: 404 });
    
    return { data: result[0], message: 'Credential metadata updated' };
  }

  // DELETE /api/v1/admin/external-credentials/:id — Revoke credential
  if (method === 'DELETE' && path.match(/^\/api\/v1\/admin\/external-credentials\/([0-9a-f-]+)$/i)) {
    const credentialId = path.match(/^\/api\/v1\/admin\/external-credentials\/([0-9a-f-]+)$/i)[1];
    
    const cred = await db.select('external_credentials', { select: 'key_id,credential_type', id: `eq.${credentialId}` }, { token });
    if (!cred || cred.length === 0) throw Object.assign(new Error('Credential not found'), { status: 404 });
    
    await db.update('external_credentials', { id: `eq.${credentialId}` }, { is_active: false }, { token });
    
    await logEncryptionAction(db, 'revoke_key', cred[0].key_id, cred[0].credential_type, {
      actorId: 'current_user',
      targetType: 'external_credential',
      targetId: credentialId,
      success: true
    }, { token });
    
    return { data: { success: true }, message: 'Credential revoked' };
  }

  // ============================================================
  // SCHEDULED JOBS MANAGEMENT
  // ============================================================

  // Initialize scheduler on first use
  let schedulerInstance = null;
  function getSchedulerInstance() {
    if (!schedulerInstance) {
      schedulerInstance = getScheduler();
      // Register default jobs if not already registered
      if (schedulerInstance.jobs.size === 0) {
        schedulerInstance.registerDefaultJobs();
      }
    }
    return schedulerInstance;
  }

  // GET /api/v1/admin/jobs — List all jobs with status
  if (method === 'GET' && path === '/api/v1/admin/jobs') {
    const scheduler = getSchedulerInstance();
    const status = scheduler.getStatus();
    return { data: status };
  }

  // POST /api/v1/admin/jobs/:jobName/trigger — Manually trigger a job
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/jobs\/([a-z_]+)\/trigger$/i)) {
    const jobName = path.match(/^\/api\/v1\/admin\/jobs\/([a-z_]+)\/trigger$/i)[1];
    const body = await readJson(req);
    const options = body || {};
    
    const scheduler = getSchedulerInstance();
    try {
      const result = await scheduler.trigger(jobName, options);
      return { data: result, message: `Job ${jobName} triggered` };
    } catch (error) {
      throw Object.assign(new Error(error.message), { status: 400 });
    }
  }

  // PATCH /api/v1/admin/jobs/:jobName — Enable/disable job
  if (method === 'PATCH' && path.match(/^\/api\/v1\/admin\/jobs\/([a-z_]+)$/i)) {
    const jobName = path.match(/^\/api\/v1\/admin\/jobs\/([a-z_]+)$/i)[1];
    const body = await readJson(req);
    const { enabled } = body;
    
    if (typeof enabled !== 'boolean') {
      throw Object.assign(new Error('enabled (boolean) required'), { status: 400 });
    }
    
    const scheduler = getSchedulerInstance();
    try {
      scheduler.setEnabled(jobName, enabled);
      return { data: { jobName, enabled }, message: `Job ${enabled ? 'enabled' : 'disabled'}` };
    } catch (error) {
      throw Object.assign(new Error(error.message), { status: 400 });
    }
  }

  // POST /api/v1/admin/jobs/register — Register new job
  if (method === 'POST' && path === '/api/v1/admin/jobs/register') {
    const body = await readJson(req);
    const { jobName, cronExpression, enabled = true, options = {} } = body;
    
    if (!jobName || !cronExpression) {
      throw Object.assign(new Error('jobName and cronExpression required'), { status: 400 });
    }
    
    const scheduler = getSchedulerInstance();
    try {
      scheduler.register(jobName, cronExpression, { enabled, jobOptions: options });
      return { data: { jobName, cronExpression, enabled }, message: 'Job registered' };
    } catch (error) {
      throw Object.assign(new Error(error.message), { status: 400 });
    }
  }

  // DELETE /api/v1/admin/jobs/:jobName — Unregister job
  if (method === 'DELETE' && path.match(/^\/api\/v1\/admin\/jobs\/([a-z_]+)$/i)) {
    const jobName = path.match(/^\/api\/v1\/admin\/jobs\/([a-z_]+)$/i)[1];
    const scheduler = getSchedulerInstance();
    scheduler.unregister(jobName);
    return { data: { jobName }, message: 'Job unregistered' };
  }

  // GET /api/v1/admin/jobs/runs/:jobName — Get job run history
  if (method === 'GET' && path.match(/^\/api\/v1\/admin\/jobs\/runs\/([a-z_]+)$/i)) {
    const jobName = path.match(/^\/api\/v1\/admin\/jobs\/runs\/([a-z_]+)$/i)[1];
    const { limit, offset } = parsePagination(url);
    
    // Get job_id from scheduled_jobs
    const job = await db.select('scheduled_jobs', { select: 'id', job_name: `eq.${jobName}` }, { token });
    if (!job || job.length === 0) {
      throw Object.assign(new Error('Job not found'), { status: 404 });
    }
    
    const jobId = job[0].id;
    const query = {
      select: '*',
      limit,
      offset,
      order: 'started_at.desc',
      job_id: `eq.${jobId}`
    };
    
    const data = await db.select('job_runs', query, { token });
    return { data, meta: { limit, offset } };
  }

  // POST /api/v1/admin/jobs/runs/:runId/retry — Retry failed job run
  if (method === 'POST' && path.match(/^\/api\/v1\/admin\/jobs\/runs\/([0-9a-f-]+)\/retry$/i)) {
    const runId = path.match(/^\/api\/v1\/admin\/jobs\/runs\/([0-9a-f-]+)\/retry$/i)[1];
    
    const run = await db.select('job_runs', { select: 'job_id,metadata', id: `eq.${runId}` }, { token });
    if (!run || run.length === 0) {
      throw Object.assign(new Error('Job run not found'), { status: 404 });
    }
    
    const { job_id, metadata } = run[0];
    const job = await db.select('scheduled_jobs', { select: 'job_name', id: `eq.${job_id}` }, { token });
    if (!job || job.length === 0) {
      throw Object.assign(new Error('Job not found'), { status: 404 });
    }
    
    const scheduler = getSchedulerInstance();
    const result = await scheduler.trigger(job[0].job_name, metadata || {});
    
    return { data: result, message: 'Job retry triggered' };
  }

  // Not found
  throw Object.assign(new Error('Admin endpoint not found'), { status: 404, code: 'NOT_FOUND' });
}

// Helper to read JSON body
async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('invalid JSON body'), { status: 400 }); }
}