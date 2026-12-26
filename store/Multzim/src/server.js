import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { URL } from 'node:url';
import { SupabaseRestClient, SupabaseRestError } from './adapters/supabase-rest.js';
import { assertTransition } from './domain/state-machines.js';
import { authToken, json, readJson } from './http.js';
import { handleAuthMe, handleChangePassword, handleForgotPassword, handleLogin, handleLogout, handleRefresh, handleRegister, handleResetPassword } from './routes/auth.js';
import { handleAdminRoutes } from './routes/admin.js';
import {
  createConversation,
  createInvoice,
  createTicket,
  getInvoice,
  getTicket,
  listContacts,
  listConversations,
  listInvoices,
  listMessages,
  listTickets,
  requireSession,
  sendMessage
} from './routes/workspace.js';

const env = process.env;
const port = Number(env.PORT || 3000);
const storeRoot = resolve(new URL('../public/store/', import.meta.url).pathname);
const shopRoot = resolve(new URL('../public/shop/', import.meta.url).pathname);
const designRoot = resolve(new URL('../public/design/', import.meta.url).pathname);
const adminRoot = resolve(new URL('../public/admin/', import.meta.url).pathname);
const hasSupabase = Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);
const supabase = hasSupabase ? new SupabaseRestClient({
  url: env.SUPABASE_URL,
  anonKey: env.SUPABASE_ANON_KEY,
  serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY
}) : null;

function requireSupabase() {
  if (!supabase) throw Object.assign(new Error('Supabase is not configured'), { status: 503, code: 'SUPABASE_NOT_CONFIGURED' });
  return supabase;
}

function requireServiceRole() {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw Object.assign(new Error('server-only Supabase service role is not configured'), { status: 503, code: 'SERVICE_ROLE_NOT_CONFIGURED' });
}

function providerSecretMatches(value) {
  const expected = env.PAYMENT_WEBHOOK_SECRET;
  if (!expected || !value) return false;
  const left = Buffer.from(value);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

async function serveStaticAsset(root, prefix, requestPath, res, method) {
  if (requestPath !== prefix && requestPath !== `${prefix}/` && !requestPath.startsWith(`${prefix}/`)) return false;
  const relativePath = requestPath === prefix || requestPath === `${prefix}/`
    ? 'index.html'
    : requestPath.slice(`${prefix}/`.length);
  const filePath = resolve(root, relativePath);
  if (!filePath.startsWith(`${root}/`)) return false;
  try {
    const body = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': contentType(filePath), 'Cache-Control': 'no-cache' });
    if (method === 'HEAD') res.end();
    else res.end(body);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return false;
    throw error;
  }
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  return /^https:\/\/((www|api|preview)\.)?alassli\.com$/i.test(origin)
    || /^https:\/\/alassli-com\.vercel\.app$/i.test(origin)
    || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-webhook-id, x-webhook-secret');
}

async function route(req, res) {
  applyCors(req, res);
  if ((req.method || 'GET') === 'OPTIONS') {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const requestPath = url.pathname;
  const path = requestPath === '/store' || requestPath === '/store/'
    ? '/'
    : requestPath.startsWith('/store/')
      ? requestPath.slice('/store'.length)
      : requestPath;
  const method = req.method || 'GET';
  const token = authToken(req);

  if ((method === 'GET' || method === 'HEAD') && (requestPath === '/login.html' || requestPath === '/register.html')) {
    res.writeHead(302, { Location: `/store${requestPath}`, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  if ((method === 'GET' || method === 'HEAD') && await serveStaticAsset(storeRoot, '/store', requestPath, res, method)) return;
  if ((method === 'GET' || method === 'HEAD') && await serveStaticAsset(shopRoot, '/shop', requestPath, res, method)) return;
  if ((method === 'GET' || method === 'HEAD') && await serveStaticAsset(designRoot, '/design', requestPath, res, method)) return;
  if ((method === 'GET' || method === 'HEAD') && await serveStaticAsset(adminRoot, '/admin', requestPath, res, method)) return;

  if (method === 'GET' && path === '/') {
    return json(res, 200, {
      ok: true,
      service: 'alassli-platform',
      mode: 'dashboard-enabled',
      message: 'alassli platform API is running',
      health: '/health',
      api: '/api/v1',
      dashboard: '/store',
      storefront: '/shop',
      designGuide: '/design'
    });
  }

  if (method === 'GET' && path === '/health') {
    return json(res, 200, { ok: true, service: 'alassli-platform', supabaseConfigured: hasSupabase, ui: ['store-dashboard', 'public-storefront'] });
  }

  if (method === 'GET' && path === '/manus-routes.json') {
    return json(res, 200, { routes: [
      { path: '/store', title: 'لوحة متجر alassli' },
      { path: '/shop', title: 'المتجر العام لـ alassli' },
      { path: '/design', title: 'دليل تصميم منصة alassli' }
    ] });
  }

  if (method === 'GET' && path === '/api/v1') {
    return json(res, 200, {
      name: 'alassli platform API',
      version: '0.1.0',
      ui: true,
      dashboard: '/store',
      admin: '/admin',
      storefront: '/shop',
      designGuide: '/design',
      endpoints: [
        'GET /health',
        '--- Auth ---',
        'POST /api/v1/auth/register',
        'POST /api/v1/auth/login',
        'POST /api/v1/auth/refresh',
        'GET /api/v1/auth/me',
        'POST /api/v1/auth/logout',
        'POST /api/v1/auth/change-password',
        'POST /api/v1/auth/forgot-password',
        'POST /api/v1/auth/reset-password',
        '--- Workspace ---',
        'GET /api/v1/invoices',
        'POST /api/v1/invoices',
        'GET /api/v1/invoices/:id',
        'GET /api/v1/contacts',
        'GET /api/v1/conversations',
        'POST /api/v1/conversations',
        'GET /api/v1/conversations/:id/messages',
        'POST /api/v1/conversations/:id/messages',
        'GET /api/v1/support/tickets',
        'POST /api/v1/support/tickets',
        'GET /api/v1/support/tickets/:id',
        'GET /api/v1/dashboard/metrics',
        'GET /api/v1/dashboard/market',
        'GET /api/v1/catalog/products',
        'GET /api/v1/catalog/services',
        'POST /api/v1/checkout/session',
        'POST /api/v1/orders/:id/transition',
        'POST /api/v1/downloads/:assetId/grant',
        'POST /api/v1/webhooks/:provider',
        '--- Admin (Platform Staff) ---',
        'GET /api/v1/admin/organizations',
        'GET /api/v1/admin/organizations/:id',
        'POST /api/v1/admin/organizations/:id/subscription/change-plan',
        'POST /api/v1/admin/organizations/:id/subscription/cancel',
        'GET /api/v1/admin/vendors',
        'GET /api/v1/admin/vendors/:id',
        'POST /api/v1/admin/vendors/:id/kyc/review',
        'POST /api/v1/admin/vendors/:id/status',
        'GET /api/v1/admin/invoices',
        'GET /api/v1/admin/invoices/:id',
        'POST /api/v1/admin/invoices/:id/mark-paid',
        'GET /api/v1/admin/reports/platform-metrics',
        'GET /api/v1/admin/reports/mrr',
        'GET /api/v1/admin/reports/org-health',
        'GET /api/v1/admin/reports/vendor-onboarding',
        'GET /api/v1/admin/audit-log',
        'POST /api/v1/admin/impersonate',
        'POST /api/v1/admin/impersonation/:id/end',
        'GET /api/v1/admin/impersonation/active',
        'GET /api/v1/admin/plans',
        'POST /api/v1/admin/plans',
        'PATCH /api/v1/admin/plans/:id',
        '--- Encryption (Platform Staff) ---',
        'GET /api/v1/admin/encryption/keys',
        'POST /api/v1/admin/encryption/keys',
        'POST /api/v1/admin/encryption/keys/:keyId/rotate',
        'GET /api/v1/admin/encryption/audit',
        'POST /api/v1/admin/encryption/decrypt-test',
        'GET /api/v1/admin/external-credentials',
        'POST /api/v1/admin/external-credentials',
        'GET /api/v1/admin/external-credentials/:id/decrypt',
        'PATCH /api/v1/admin/external-credentials/:id',
        'DELETE /api/v1/admin/external-credentials/:id'
      ]
    });
  }

  // ---- Auth: registration, login, session ----
  if (method === 'GET' && path === '/api/v1/auth/me') {
    const db = requireSupabase();
    return json(res, 200, await handleAuthMe(db, req, token));
  }

  if (method === 'POST' && path === '/api/v1/auth/register') {
    const db = requireSupabase();
    return json(res, 201, await handleRegister(db, req));
  }

  if (method === 'POST' && path === '/api/v1/auth/login') {
    const db = requireSupabase();
    return json(res, 200, await handleLogin(db, req));
  }

  if (method === 'POST' && path === '/api/v1/auth/refresh') {
    const db = requireSupabase();
    return json(res, 200, await handleRefresh(db, req));
  }

  if (method === 'POST' && path === '/api/v1/auth/logout') {
    const db = requireSupabase();
    return json(res, 200, await handleLogout(db, req, token));
  }

  if (method === 'POST' && path === '/api/v1/auth/change-password') {
    const db = requireSupabase();
    return json(res, 200, await handleChangePassword(db, req, token));
  }

  if (method === 'POST' && path === '/api/v1/auth/forgot-password') {
    const db = requireSupabase();
    return json(res, 200, await handleForgotPassword(db, req));
  }

  if (method === 'POST' && path === '/api/v1/auth/reset-password') {
    const db = requireSupabase();
    return json(res, 200, await handleResetPassword(db, req, token));
  }

  // ---- Workspace: invoices ----
  const invoiceIdMatch = path.match(/^\/api\/v1\/invoices\/([0-9a-f-]+)$/i);
  if (method === 'GET' && path === '/api/v1/invoices') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await listInvoices(db, session, token, url));
  }

  if (method === 'POST' && path === '/api/v1/invoices') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    const body = await readJson(req);
    return json(res, 201, await createInvoice(db, session, body));
  }

  if (method === 'GET' && invoiceIdMatch) {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await getInvoice(db, session, token, invoiceIdMatch[1]));
  }

  // ---- Workspace: contacts and customer messaging ----
  if (method === 'GET' && path === '/api/v1/contacts') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await listContacts(db, session));
  }

  const conversationMessagesMatch = path.match(/^\/api\/v1\/conversations\/([0-9a-f-]+)\/messages$/i);
  if (method === 'GET' && path === '/api/v1/conversations') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await listConversations(db, session, token, url));
  }

  if (method === 'POST' && path === '/api/v1/conversations') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    const body = await readJson(req);
    return json(res, 201, await createConversation(db, session, token, body));
  }

  if (method === 'GET' && conversationMessagesMatch) {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await listMessages(db, session, token, conversationMessagesMatch[1]));
  }

  if (method === 'POST' && conversationMessagesMatch) {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    const body = await readJson(req);
    return json(res, 201, await sendMessage(db, session, token, conversationMessagesMatch[1], body));
  }

  // ---- Workspace: support tickets ----
  const ticketIdMatch = path.match(/^\/api\/v1\/support\/tickets\/([0-9a-f-]+)$/i);
  if (method === 'GET' && path === '/api/v1/support/tickets') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await listTickets(db, session, token, url));
  }

  if (method === 'POST' && path === '/api/v1/support/tickets') {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    const body = await readJson(req);
    return json(res, 201, await createTicket(db, session, token, body));
  }

  if (method === 'GET' && ticketIdMatch) {
    const db = requireSupabase();
    const session = await requireSession(db, token);
    return json(res, 200, await getTicket(db, session, token, ticketIdMatch[1]));
  }

  // مسارات لوحة التشغيل: تُملأ من Supabase عند ربطه، ولا تُرجع أي أرقام توضيحية
  if (method === 'GET' && path === '/api/v1/dashboard/metrics') {
    return json(res, 200, { data: { metrics: [], currency: 'SAR', connected: hasSupabase } });
  }

  if (method === 'GET' && path === '/api/v1/dashboard/market') {
    return json(res, 200, {
      data: {
        channels: [], weekly_sales_minor: [], sector_growth_pct: null,
        average_order_minor: null, market_penetration_pct: null,
        currency: 'SAR', connected: hasSupabase
      }
    });
  }

  if (method === 'GET' && path === '/api/v1/catalog/products') {
    const db = requireSupabase();
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 20), 1), 100);
    const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
    const query = {
      select: 'id,vendor_id,category_id,slug,title,summary,description,price_minor,currency,tax_bps,version,license_type,metadata,created_at',
      status: 'eq.published',
      limit,
      offset,
      order: 'created_at.desc'
    };
    if (url.searchParams.get('category_id')) query.category_id = `eq.${url.searchParams.get('category_id')}`;
    return json(res, 200, { data: await db.select('products', query, { token }) });
  }

  if (method === 'GET' && path === '/api/v1/catalog/services') {
    const db = requireSupabase();
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 20), 1), 100);
    const query = {
      select: 'id,vendor_id,category_id,slug,title,summary,description,delivery_days,metadata,created_at',
      status: 'eq.published',
      limit,
      order: 'created_at.desc'
    };
    return json(res, 200, { data: await db.select('services', query, { token }) });
  }

  if (method === 'POST' && path === '/api/v1/checkout/session') {
    const db = requireSupabase();
    if (!token) throw Object.assign(new Error('Bearer token is required'), { status: 401 });
    const body = await readJson(req);
    if (!Array.isArray(body.items) || body.items.length === 0) throw Object.assign(new Error('items are required'), { status: 400 });
    if (!body.idempotency_key || String(body.idempotency_key).length > 120) throw Object.assign(new Error('idempotency_key is required'), { status: 400 });
    const order = await db.rpc('create_checkout_order', {
      p_items: body.items,
      p_currency: body.currency || 'SAR',
      p_idempotency_key: body.idempotency_key
    }, { token });
    return json(res, 201, { data: order, payment: { provider: env.PAYMENT_PROVIDER || 'adapter-not-configured', status: 'pending_provider_setup' } });
  }

  const transitionMatch = path.match(/^\/api\/v1\/orders\/([0-9a-f-]+)\/transition$/i);
  if (method === 'POST' && transitionMatch) {
    const db = requireSupabase();
    if (!token) throw Object.assign(new Error('Bearer token is required'), { status: 401 });
    const body = await readJson(req);
    if (!body.to_status) throw Object.assign(new Error('to_status is required'), { status: 400 });
    const result = await db.rpc('transition_order', { p_order_id: transitionMatch[1], p_to_status: body.to_status }, { token });
    return json(res, 200, { data: result });
  }

  const downloadMatch = path.match(/^\/api\/v1\/downloads\/([0-9a-f-]+)\/grant$/i);
  if (method === 'POST' && downloadMatch) {
    const db = requireSupabase();
    if (!token) throw Object.assign(new Error('Bearer token is required'), { status: 401 });
    requireServiceRole();
    const grant = await db.rpc('create_download_grant', { p_asset_id: downloadMatch[1] }, { token });
    const row = Array.isArray(grant) ? grant[0] : grant;
    if (!row?.storage_path) throw Object.assign(new Error('download grant was not created'), { status: 409 });
    const signed = await db.createSignedStorageUrl(env.SUPABASE_PRIVATE_BUCKET || 'digital-assets', row.storage_path, Number(env.DOWNLOAD_URL_TTL_SECONDS || 300));
    return json(res, 200, { data: { signed_url: signed?.signedURL || signed?.signedUrl, expires_in_seconds: Number(env.DOWNLOAD_URL_TTL_SECONDS || 300), download_event_id: row.download_event_id } });
  }

  const webhookMatch = path.match(/^\/api\/v1\/webhooks\/([a-z0-9_-]+)$/i);
  if (method === 'POST' && webhookMatch) {
    const db = requireSupabase();
    requireServiceRole();
    if (!providerSecretMatches(req.headers['x-webhook-secret'])) throw Object.assign(new Error('invalid webhook authentication'), { status: 401 });
    const body = await readJson(req);
    const eventId = req.headers['x-webhook-id'] || body.id;
    if (!eventId) throw Object.assign(new Error('webhook event id is required'), { status: 400 });
    const result = await db.rpc('record_payment_webhook', { p_provider: webhookMatch[1], p_event_id: String(eventId), p_payload: body });
    return json(res, 202, { accepted: true, data: result });
  }

  // Admin routes (require platform staff role)
  if (path.startsWith('/api/v1/admin/')) {
    const db = requireSupabase();
    try {
      const result = await handleAdminRoutes(req, res, db, path, method, token);
      return json(res, 200, result);
    } catch (error) {
      const status = error.status || 500;
      return json(res, status, { error: error.code || 'admin_error', message: error.message });
    }
  }

  return json(res, 404, { error: 'not_found' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    const status = error instanceof SupabaseRestError ? (error.status >= 400 && error.status < 600 ? error.status : 502) : (error.status || 500);
    json(res, status, { error: error.code || 'request_failed', message: error.message, details: error instanceof SupabaseRestError ? error.details : undefined });
  });
});

server.listen(port, '0.0.0.0', () => console.log(`alassli platform API listening on ${port}`));
