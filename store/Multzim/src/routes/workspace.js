/**
 * Workspace API Routes — invoices, customer messaging, support tickets
 * Mounted at /api/v1 (all routes require an authenticated session)
 *
 * Permission model:
 * - Reads use the caller's JWT so Supabase RLS is exercised.
 * - Writes that RLS does not allow for members (invoices, conversations) go
 *   through the server with explicit membership checks (service role).
 */

import { fail, parsePagination, readJson, requireFields } from '../http.js';
import { calculateTax } from '../domain/money.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89abAB][0-9a-f]{3}-[0-9a-fA-F]{12}$/i;
const PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
const ORG_ADMIN_ROLES = new Set(['owner', 'manager']);

function text(value, field, { min = 1, max = 200, required = true } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) fail(`${field} is required`, 400, 'VALIDATION_ERROR');
    return null;
  }
  const v = String(value).trim();
  if (v.length < min || v.length > max) {
    fail(`${field} must be between ${min} and ${max} characters`, 400, 'VALIDATION_ERROR');
  }
  return v;
}

function int(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER, required = true, def = null } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) fail(`${field} is required`, 400, 'VALIDATION_ERROR');
    return def;
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    fail(`${field} must be an integer between ${min} and ${max}`, 400, 'VALIDATION_ERROR');
  }
  return n;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

/** Validate the bearer token against Supabase Auth and return the session user. */
export async function requireSession(db, token) {
  if (!token) fail('Bearer token is required', 401, 'UNAUTHORIZED');
  let payload;
  try {
    payload = await db.authUser(token);
  } catch {
    fail('Session is invalid or expired', 401, 'UNAUTHORIZED');
  }
  const user = payload?.user || payload;
  if (!user?.id) fail('Session is invalid or expired', 401, 'UNAUTHORIZED');
  return { id: user.id, email: user.email || null };
}

async function activeMemberships(db, userId) {
  const rows = await db.select('organization_members', {
    user_id: `eq.${userId}`,
    select: 'organization_id,role,status'
  });
  return asArray(rows).filter((row) => row.status === 'active');
}

async function requireOrgAdmin(db, session, organizationId) {
  const rows = await activeMemberships(db, session.id);
  const membership = rows.find((row) => row.organization_id === organizationId && ORG_ADMIN_ROLES.has(row.role));
  if (!membership) fail('Organization admin access is required for this organization', 403, 'FORBIDDEN');
  return membership;
}

async function requireConversationMember(db, session, conversationId) {
  if (!UUID_RE.test(conversationId)) fail('Conversation not found', 404, 'NOT_FOUND');
  const rows = await db.select('conversation_members', {
    select: 'conversation_id',
    conversation_id: `eq.${conversationId}`,
    user_id: `eq.${session.id}`
  });
  if (!asArray(rows).length) fail('Conversation not found', 404, 'NOT_FOUND');
}

// ============================================================
// INVOICES
// ============================================================

export async function listInvoices(db, session, token, url) {
  const { limit, offset } = parsePagination(url);
  const orgIds = (await activeMemberships(db, session.id)).map((row) => row.organization_id);
  if (!orgIds.length) return { data: [], meta: { limit, offset } };

  const invoices = await db.select('invoices', {
    select: 'id,organization_id,subscription_id,number,status,currency,subtotal_minor,tax_minor,total_minor,amount_paid_minor,amount_due_minor,period_start,period_end,issued_at,due_at,paid_at,voided_at,metadata',
    organization_id: `in.(${orgIds.join(',')})`,
    order: 'issued_at.desc',
    limit,
    offset
  }, { token });

  const list = asArray(invoices);
  let items = [];
  if (list.length) {
    items = await db.select('invoice_items', {
      select: 'id,invoice_id,type,description_ar,description_en,quantity,unit_amount_minor,total_amount_minor,tax_bps,tax_amount_minor,sort_order',
      invoice_id: `in.(${list.map((i) => i.id).join(',')})`,
      order: 'sort_order.asc'
    }, { token });
  }

  const byInvoice = new Map();
  for (const item of asArray(items)) {
    if (!byInvoice.has(item.invoice_id)) byInvoice.set(item.invoice_id, []);
    byInvoice.get(item.invoice_id).push(item);
  }
  return { data: list.map((i) => ({ ...i, items: byInvoice.get(i.id) || [] })), meta: { limit, offset } };
}

export async function createInvoice(db, session, body) {
  const adminMemberships = (await activeMemberships(db, session.id)).filter((row) => ORG_ADMIN_ROLES.has(row.role));
  if (!adminMemberships.length) fail('Organization admin access is required to create invoices', 403, 'FORBIDDEN');
  const organizationId = body.organization_id
    ? text(body.organization_id, 'organization_id', { max: 64 })
    : adminMemberships[0].organization_id;
  if (!UUID_RE.test(organizationId)) fail('organization_id must be a UUID', 400, 'VALIDATION_ERROR');
  await requireOrgAdmin(db, session, organizationId);

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length || rawItems.length > 50) fail('items must contain between 1 and 50 line items', 400, 'VALIDATION_ERROR');

  const items = rawItems.map((raw, index) => {
    const description = text(raw?.description, `items[${index}].description`, { max: 200 });
    const quantity = int(raw?.quantity, `items[${index}].quantity`, { min: 1, max: 1000 });
    const unitAmountMinor = int(raw?.unit_amount_minor, `items[${index}].unit_amount_minor`, { min: 0, max: 100_000_000 });
    const taxBps = int(raw?.tax_bps, `items[${index}].tax_bps`, { min: 0, max: 10_000, required: false, def: 0 });
    const subtotalMinor = unitAmountMinor * quantity;
    const taxMinor = calculateTax(subtotalMinor, taxBps);
    return { description, quantity, unit_amount_minor: unitAmountMinor, tax_bps: taxBps, subtotalMinor, taxMinor, totalMinor: subtotalMinor + taxMinor };
  });

  const subtotalMinor = items.reduce((sum, item) => sum + item.subtotalMinor, 0);
  const taxMinor = items.reduce((sum, item) => sum + item.taxMinor, 0);
  const totalMinor = subtotalMinor + taxMinor;
  const dueDays = int(body.due_days, 'due_days', { min: 1, max: 365, required: false, def: 30 });
  const customerName = body.customer_name ? text(body.customer_name, 'customer_name', { max: 160, required: false }) : null;
  const customerEmail = body.customer_email ? text(body.customer_email, 'customer_email', { max: 200, required: false }) : null;
  const notes = body.notes ? text(body.notes, 'notes', { max: 2000, required: false }) : null;

  const subs = await db.select('organization_subscriptions', {
    select: 'id,status',
    organization_id: `eq.${organizationId}`,
    order: 'current_period_end.desc',
    limit: 1
  });
  const subscription = asArray(subs)[0];
  if (!subscription) fail('No active subscription found for this organization', 409, 'SUBSCRIPTION_REQUIRED');

  const number = await db.rpc('next_invoice_number', {});
  const now = new Date();
  const periodEnd = new Date(now);
  periodEnd.setUTCDate(periodEnd.getUTCDate() + 30);
  const dueAt = new Date(now);
  dueAt.setUTCDate(dueAt.getUTCDate() + dueDays);

  const invoiceRows = await db.insert('invoices', [{
    organization_id: organizationId,
    subscription_id: subscription.id,
    number: typeof number === 'string' ? number : String(number),
    status: 'open',
    currency: 'SAR',
    subtotal_minor: subtotalMinor,
    tax_minor: taxMinor,
    total_minor: totalMinor,
    amount_paid_minor: 0,
    amount_due_minor: totalMinor,
    period_start: now.toISOString(),
    period_end: periodEnd.toISOString(),
    issued_at: now.toISOString(),
    due_at: dueAt.toISOString(),
    metadata: { customer_name: customerName, customer_email: customerEmail, notes, created_by: session.id, source: 'dashboard' }
  }]);
  const invoice = asArray(invoiceRows)[0];
  if (!invoice?.id) fail('Invoice was not created', 502, 'INVOICE_CREATE_FAILED');

  const itemRows = await db.insert('invoice_items', items.map((item, index) => ({
    invoice_id: invoice.id,
    type: 'addon',
    description_ar: item.description,
    quantity: item.quantity,
    unit_amount_minor: item.unit_amount_minor,
    total_amount_minor: item.totalMinor,
    tax_bps: item.tax_bps,
    tax_amount_minor: item.taxMinor,
    sort_order: index
  })));

  return {
    data: { ...invoice, items: asArray(itemRows) },
    message: 'تم إنشاء الفاتورة بنجاح'
  };
}

export async function getInvoice(db, session, token, invoiceId) {
  if (!UUID_RE.test(invoiceId)) fail('Invoice not found', 404, 'NOT_FOUND');
  const rows = await db.select('invoices', { select: '*', id: `eq.${invoiceId}` }, { token });
  const invoice = asArray(rows)[0];
  if (!invoice) fail('Invoice not found', 404, 'NOT_FOUND');
  const items = await db.select('invoice_items', { select: '*', invoice_id: `eq.${invoiceId}`, order: 'sort_order.asc' }, { token });
  return { data: { ...invoice, items: asArray(items) } };
}

// ============================================================
// CONTACTS & CUSTOMER MESSAGING
// ============================================================

export async function listContacts(db, session) {
  const orgIds = (await activeMemberships(db, session.id)).map((row) => row.organization_id);
  if (!orgIds.length) return { data: [] };

  const members = await db.select('organization_members', {
    select: 'organization_id,user_id,role,status',
    organization_id: `in.(${orgIds.join(',')})`
  });
  const userIds = [...new Set(asArray(members).map((m) => m.user_id).filter((id) => id !== session.id))];
  if (!userIds.length) return { data: [] };

  const profiles = await db.select('profiles', {
    select: 'id,display_name,email,phone,account_status',
    id: `in.(${userIds.join(',')})`
  });
  const byId = new Map(asArray(profiles).map((p) => [p.id, p]));
  const seen = new Set();
  const data = [];
  for (const member of asArray(members)) {
    if (member.user_id === session.id || member.status !== 'active') continue;
    const key = `${member.user_id}:${member.organization_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const profile = byId.get(member.user_id);
    data.push({
      user_id: member.user_id,
      display_name: profile?.display_name || '',
      email: profile?.email || null,
      role: member.role,
      organization_id: member.organization_id
    });
  }
  return { data };
}

export async function listConversations(db, session, token, url) {
  const { limit, offset } = parsePagination(url);
  const mine = await db.select('conversation_members', { select: 'conversation_id', user_id: `eq.${session.id}` });
  const conversationIds = asArray(mine).map((row) => row.conversation_id);
  if (!conversationIds.length) return { data: [], meta: { limit, offset } };

  const conversations = await db.select('conversations', {
    select: 'id,subject,status,order_id,project_id,created_at',
    id: `in.(${conversationIds.join(',')})`,
    order: 'created_at.desc',
    limit,
    offset
  }, { token });
  const list = asArray(conversations);
  if (!list.length) return { data: [], meta: { limit, offset } };

  const ids = list.map((c) => c.id).join(',');
  const [members, messages] = await Promise.all([
    db.select('conversation_members', { select: 'conversation_id,user_id', conversation_id: `in.(${ids})` }, { token }),
    db.select('messages', { select: 'id,conversation_id,sender_id,body,created_at', conversation_id: `in.(${ids})`, order: 'created_at.desc', limit: 500 }, { token })
  ]);

  const memberRows = asArray(members);
  const messageRows = asArray(messages);
  const userIds = [...new Set(memberRows.map((m) => m.user_id))];
  const profiles = userIds.length
    ? await db.select('profiles', { select: 'id,display_name', id: `in.(${userIds.join(',')})` })
    : [];
  const nameById = new Map(asArray(profiles).map((p) => [p.id, p.display_name]));

  const lastByConversation = new Map();
  for (const message of messageRows) {
    if (!lastByConversation.has(message.conversation_id)) lastByConversation.set(message.conversation_id, message);
  }
  const participantsByConversation = new Map();
  for (const member of memberRows) {
    if (!participantsByConversation.has(member.conversation_id)) participantsByConversation.set(member.conversation_id, []);
    participantsByConversation.get(member.conversation_id).push({
      id: member.user_id,
      display_name: nameById.get(member.user_id) || 'مستخدم alassli'
    });
  }

  return {
    data: list.map((c) => ({
      ...c,
      participants: participantsByConversation.get(c.id) || [],
      last_message: lastByConversation.get(c.id) || null
    })),
    meta: { limit, offset }
  };
}

export async function createConversation(db, session, token, body) {
  const participantId = body.participant_user_id ? text(body.participant_user_id, 'participant_user_id', { max: 64 }) : null;
  const participantEmail = body.participant_email ? text(body.participant_email, 'participant_email', { max: 200, required: false }) : null;
  if (!participantId && !participantEmail) fail('participant_user_id or participant_email is required', 400, 'VALIDATION_ERROR');

  let participant = null;
  if (participantId) {
    if (!UUID_RE.test(participantId)) fail('participant_user_id must be a UUID', 400, 'VALIDATION_ERROR');
    const rows = await db.select('profiles', { select: 'id,display_name,email', id: `eq.${participantId}` });
    participant = asArray(rows)[0] || null;
  } else {
    const rows = await db.select('profiles', { select: 'id,display_name,email', email: `eq.${participantEmail}` });
    participant = asArray(rows)[0] || null;
  }
  if (!participant) fail('المستخدم المطلوب غير موجود', 404, 'PARTICIPANT_NOT_FOUND');
  if (participant.id === session.id) fail('لا يمكن بدء محادثة مع نفسك', 400, 'VALIDATION_ERROR');

  const subject = body.subject ? text(body.subject, 'subject', { max: 200, required: false }) : null;
  const bodyText = text(body.body, 'body', { min: 1, max: 10_000 });
  const orderId = body.order_id ? text(body.order_id, 'order_id', { max: 64, required: false }) : null;
  if (orderId && !UUID_RE.test(orderId)) fail('order_id must be a UUID', 400, 'VALIDATION_ERROR');

  // Reuse an existing open conversation between the same pair when possible.
  const theirConversations = await db.select('conversation_members', { select: 'conversation_id', user_id: `eq.${participant.id}` });
  const theirIds = asArray(theirConversations).map((row) => row.conversation_id);
  if (theirIds.length) {
    const candidates = await db.select('conversations', {
      select: 'id,subject,status,order_id,created_at',
      id: `in.(${theirIds.join(',')})`,
      status: 'eq.open',
      order: 'created_at.desc'
    });
    for (const conversation of asArray(candidates)) {
      const members = await db.select('conversation_members', { select: 'user_id', conversation_id: `eq.${conversation.id}` });
      if (asArray(members).some((m) => m.user_id === session.id)) {
        const messageRows = await db.insert('messages', [{ conversation_id: conversation.id, sender_id: session.id, body: bodyText }], { token });
        return {
          data: { conversation, message: asArray(messageRows)[0], reused: true },
          message: 'تمت إضافة رسالتك إلى المحادثة الحالية'
        };
      }
    }
  }

  const conversationRows = await db.insert('conversations', [{ subject, status: 'open', order_id: orderId || null }]);
  const conversation = asArray(conversationRows)[0];
  if (!conversation?.id) fail('Conversation was not created', 502, 'CONVERSATION_CREATE_FAILED');

  await db.insert('conversation_members', [
    { conversation_id: conversation.id, user_id: session.id },
    { conversation_id: conversation.id, user_id: participant.id }
  ]);
  const messageRows = await db.insert('messages', [{ conversation_id: conversation.id, sender_id: session.id, body: bodyText }], { token });

  return {
    data: { conversation, message: asArray(messageRows)[0], reused: false },
    message: 'تم بدء المحادثة'
  };
}

export async function listMessages(db, session, token, conversationId) {
  await requireConversationMember(db, session, conversationId);
  const rows = await db.select('messages', {
    select: 'id,conversation_id,sender_id,body,metadata,created_at',
    conversation_id: `eq.${conversationId}`,
    order: 'created_at.asc'
  }, { token });
  return { data: asArray(rows) };
}

export async function sendMessage(db, session, token, conversationId, body) {
  await requireConversationMember(db, session, conversationId);
  const bodyText = text(body?.body, 'body', { min: 1, max: 10_000 });
  const rows = await db.insert('messages', [{ conversation_id: conversationId, sender_id: session.id, body: bodyText }], { token });
  return { data: asArray(rows)[0], message: 'تم إرسال الرسالة' };
}

// ============================================================
// SUPPORT TICKETS
// ============================================================

export async function listTickets(db, session, token, url) {
  const { limit, offset } = parsePagination(url);
  const rows = await db.select('support_tickets', {
    select: 'id,subject,body,priority,status,order_id,assigned_to,created_at,updated_at',
    requester_id: `eq.${session.id}`,
    order: 'created_at.desc',
    limit,
    offset
  }, { token });
  return { data: asArray(rows), meta: { limit, offset } };
}

export async function createTicket(db, session, token, body) {
  const subject = text(body?.subject, 'subject', { max: 200 });
  const bodyText = text(body?.body, 'body', { min: 1, max: 5000 });
  const priority = body?.priority ? text(body.priority, 'priority', { max: 10, required: false }) : 'normal';
  if (!PRIORITIES.has(priority)) fail('priority must be one of: low, normal, high, urgent', 400, 'VALIDATION_ERROR');
  const orderId = body?.order_id ? text(body.order_id, 'order_id', { max: 64, required: false }) : null;
  if (orderId && !UUID_RE.test(orderId)) fail('order_id must be a UUID', 400, 'VALIDATION_ERROR');

  const rows = await db.insert('support_tickets', [{
    requester_id: session.id,
    subject,
    body: bodyText,
    priority,
    status: 'open',
    order_id: orderId || null
  }], { token });
  return { data: asArray(rows)[0], message: 'تم إنشاء تذكرة الدعم بنجاح' };
}

export async function getTicket(db, session, token, ticketId) {
  if (!UUID_RE.test(ticketId)) fail('Ticket not found', 404, 'NOT_FOUND');
  const rows = await db.select('support_tickets', { select: '*', id: `eq.${ticketId}` }, { token });
  const ticket = asArray(rows)[0];
  if (!ticket) fail('Ticket not found', 404, 'NOT_FOUND');
  return { data: ticket };
}
