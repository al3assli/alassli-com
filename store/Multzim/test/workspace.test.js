import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMockDb, makeUrl } from './mock-db.js';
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
} from '../src/routes/workspace.js';

const UUID_ORG = '11111111-1111-4111-8111-111111111111';
const UUID_USER_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const UUID_USER_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const UUID_USER_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccc3';
const UUID_UNKNOWN = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4';

async function seedOrg(db, { orgId = UUID_ORG, userId = UUID_USER_1, role = 'owner', withSubscription = true } = {}) {
  db.state.organizations.push({ id: orgId, name: 'منصة ألاسلي', status: 'active' });
  db.state.profiles.push({ id: userId, display_name: 'مستخدم تجريبي', email: `user1@example.com`, account_status: 'active' });
  db.state.organization_members.push({ organization_id: orgId, user_id: userId, role, status: 'active' });
  if (withSubscription) {
    db.state.organization_subscriptions.push({
      id: `sub-${orgId}`,
      organization_id: orgId,
      plan_id: 'plan-starter',
      status: 'active',
      current_period_end: '2027-01-01T00:00:00.000Z'
    });
  }
  db.state.sessions.set(`token-${userId}`, { id: userId, email: 'user1@example.com' });
  return { id: userId, email: 'user1@example.com' };
}

function tokenFor(userId) {
  return `token-${userId}`;
}

describe('workspace session guard', () => {
  it('requires a bearer token', async () => {
    const db = createMockDb();
    await assert.rejects(() => requireSession(db, undefined), (error) => error.status === 401);
  });

  it('rejects invalid tokens with 401', async () => {
    const db = createMockDb();
    await assert.rejects(() => requireSession(db, 'nope'), (error) => error.status === 401);
  });

  it('accepts a valid token', async () => {
    const db = createMockDb();
    await seedOrg(db);
    const session = await requireSession(db, tokenFor(UUID_USER_1));
    assert.equal(session.id, UUID_USER_1);
  });
});

describe('invoice routes', () => {
  it('creates an invoice with integer halalas math and tax', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    const result = await createInvoice(db, session, {
      items: [
        { description: 'اشتراك شهري', quantity: 2, unit_amount_minor: 10000, tax_bps: 1500 },
        { description: 'خدمة إضافية', quantity: 1, unit_amount_minor: 5000 }
      ],
      due_days: 14,
      customer_name: 'عميل تجريبي'
    });

    const invoice = result.data;
    assert.equal(invoice.status, 'open');
    assert.equal(invoice.currency, 'SAR');
    // 2*10000 + 5000 = 25000 subtotal; tax 15% on 20000 = 3000; total 28000
    assert.equal(invoice.subtotal_minor, 25000);
    assert.equal(invoice.tax_minor, 3000);
    assert.equal(invoice.total_minor, 28000);
    assert.equal(invoice.amount_due_minor, 28000);
    assert.equal(invoice.items.length, 2);
    assert.equal(invoice.items[0].total_amount_minor, 23000);
    assert.equal(invoice.items[1].total_amount_minor, 5000);
    assert.match(invoice.number, /^INV-\d{8}-\d{6}$/);
    assert.equal(db.state.invoices.length, 1);
    assert.equal(db.state.invoice_items.length, 2);
  });

  it('requires org admin membership to create invoices', async () => {
    const db = createMockDb();
    const member = await seedOrg(db, { role: 'member' });
    await assert.rejects(
      () => createInvoice(db, member, { items: [{ description: 'خدمة', quantity: 1, unit_amount_minor: 1000 }] }),
      (error) => error.status === 403
    );
  });

  it('requires an active subscription', async () => {
    const db = createMockDb();
    const session = await seedOrg(db, { withSubscription: false });
    await assert.rejects(
      () => createInvoice(db, session, { items: [{ description: 'خدمة', quantity: 1, unit_amount_minor: 1000 }] }),
      (error) => error.status === 409 && error.code === 'SUBSCRIPTION_REQUIRED'
    );
  });

  it('validates invoice items', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    await assert.rejects(
      () => createInvoice(db, session, { items: [] }),
      (error) => error.status === 400
    );
    await assert.rejects(
      () => createInvoice(db, session, { items: [{ description: 'خدمة', quantity: 0, unit_amount_minor: 1000 }] }),
      (error) => error.status === 400
    );
    await assert.rejects(
      () => createInvoice(db, session, { items: [{ description: 'خدمة', quantity: 1, unit_amount_minor: -5 }] }),
      (error) => error.status === 400
    );
  });

  it('lists invoices with grouped items for org members', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    await createInvoice(db, session, { items: [{ description: 'خدمة', quantity: 1, unit_amount_minor: 1000 }] });
    const result = await listInvoices(db, session, tokenFor(UUID_USER_1), makeUrl('/api/v1/invoices'));
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].items.length, 1);
  });

  it('fetches a single invoice', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    const created = await createInvoice(db, session, { items: [{ description: 'خدمة', quantity: 1, unit_amount_minor: 1000 }] });
    const result = await getInvoice(db, session, tokenFor(UUID_USER_1), created.data.id);
    assert.equal(result.data.id, created.data.id);
    await assert.rejects(() => getInvoice(db, session, tokenFor(UUID_USER_1), 'not-a-uuid'), (error) => error.status === 404);
  });
});

describe('contacts and messaging', () => {
  it('lists contacts from the user organizations', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    db.state.profiles.push({ id: UUID_USER_2, display_name: 'زميل الفريق', email: 'user2@example.com', account_status: 'active' });
    db.state.organization_members.push({ organization_id: UUID_ORG, user_id: UUID_USER_2, role: 'member', status: 'active' });

    const result = await listContacts(db, session);
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].user_id, UUID_USER_2);
    assert.equal(result.data[0].display_name, 'زميل الفريق');
  });

  it('starts a conversation with members and first message', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    db.state.profiles.push({ id: UUID_USER_2, display_name: 'زميل', email: 'user2@example.com', account_status: 'active' });

    const result = await createConversation(db, session, tokenFor(UUID_USER_1), {
      participant_user_id: UUID_USER_2,
      subject: 'استفسار عن الفاتورة',
      body: 'السلام عليكم، لدي استفسار.'
    });

    assert.equal(result.data.reused, false);
    assert.equal(result.data.conversation.subject, 'استفسار عن الفاتورة');
    assert.equal(db.state.conversations.length, 1);
    assert.equal(db.state.conversation_members.length, 2);
    assert.equal(db.state.messages.length, 1);
    assert.equal(db.state.messages[0].sender_id, UUID_USER_1);
  });

  it('reuses an existing open conversation between the same pair', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    db.state.profiles.push({ id: UUID_USER_2, display_name: 'زميل', email: 'user2@example.com', account_status: 'active' });

    const first = await createConversation(db, session, tokenFor(UUID_USER_1), { participant_user_id: UUID_USER_2, body: 'رسالة أولى' });
    const second = await createConversation(db, session, tokenFor(UUID_USER_1), { participant_user_id: UUID_USER_2, body: 'رسالة ثانية' });

    assert.equal(second.data.reused, true);
    assert.equal(second.data.conversation.id, first.data.conversation.id);
    assert.equal(db.state.conversations.length, 1);
    assert.equal(db.state.messages.length, 2);
  });

  it('blocks messaging yourself or unknown participants', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    await assert.rejects(
      () => createConversation(db, session, tokenFor(UUID_USER_1), { participant_user_id: UUID_USER_1, body: 'مرحبا' }),
      (error) => error.status === 400
    );
    await assert.rejects(
      () => createConversation(db, session, tokenFor(UUID_USER_1), { participant_user_id: UUID_UNKNOWN, body: 'مرحبا' }),
      (error) => error.status === 404
    );
  });

  it('lists conversations with participants and last message', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    db.state.profiles.push({ id: UUID_USER_2, display_name: 'زميل', email: 'user2@example.com', account_status: 'active' });
    await createConversation(db, session, tokenFor(UUID_USER_1), { participant_user_id: UUID_USER_2, body: 'رسالة' });

    const result = await listConversations(db, session, tokenFor(UUID_USER_1), makeUrl('/api/v1/conversations'));
    assert.equal(result.data.length, 1);
    assert.equal(result.data[0].participants.length, 2);
    assert.equal(result.data[0].last_message.body, 'رسالة');
  });

  it('allows members to send and read messages, and blocks non-members', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    db.state.profiles.push({ id: UUID_USER_2, display_name: 'زميل', email: 'user2@example.com', account_status: 'active' });
    const created = await createConversation(db, session, tokenFor(UUID_USER_1), { participant_user_id: UUID_USER_2, body: 'رسالة' });
    const conversationId = created.data.conversation.id;

    const sent = await sendMessage(db, session, tokenFor(UUID_USER_1), conversationId, { body: 'رد إضافي' });
    assert.equal(sent.data.sender_id, UUID_USER_1);

    const messages = await listMessages(db, session, tokenFor(UUID_USER_1), conversationId);
    assert.equal(messages.data.length, 2);

    db.state.sessions.set(tokenFor(UUID_USER_3), { id: UUID_USER_3, email: 'user3@example.com' });
    db.state.profiles.push({ id: UUID_USER_3, display_name: 'غريب', email: 'user3@example.com', account_status: 'active' });
    await assert.rejects(
      () => sendMessage(db, { id: UUID_USER_3 }, tokenFor(UUID_USER_3), conversationId, { body: 'تسلل' }),
      (error) => error.status === 404
    );
    await assert.rejects(
      () => listMessages(db, { id: UUID_USER_3 }, tokenFor(UUID_USER_3), conversationId),
      (error) => error.status === 404
    );
  });
});

describe('support tickets', () => {
  it('creates a ticket owned by the requester', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    const result = await createTicket(db, session, tokenFor(UUID_USER_1), {
      subject: 'مشكلة في الفوترة',
      body: 'الفاتورة لا تظهر بشكل صحيح.',
      priority: 'high'
    });
    assert.equal(result.data.requester_id, UUID_USER_1);
    assert.equal(result.data.status, 'open');
    assert.equal(result.data.priority, 'high');
  });

  it('validates ticket priority and body', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    await assert.rejects(
      () => createTicket(db, session, tokenFor(UUID_USER_1), { subject: 'موضوع', body: 'تفاصيل', priority: 'mega' }),
      (error) => error.status === 400
    );
    await assert.rejects(
      () => createTicket(db, session, tokenFor(UUID_USER_1), { subject: 'موضوع', body: '' }),
      (error) => error.status === 400
    );
  });

  it('lists and fetches own tickets', async () => {
    const db = createMockDb();
    const session = await seedOrg(db);
    const created = await createTicket(db, session, tokenFor(UUID_USER_1), { subject: 'موضوع', body: 'تفاصيل' });
    const list = await listTickets(db, session, tokenFor(UUID_USER_1), makeUrl('/api/v1/support/tickets'));
    assert.equal(list.data.length, 1);
    const single = await getTicket(db, session, tokenFor(UUID_USER_1), created.data.id);
    assert.equal(single.data.id, created.data.id);
    await assert.rejects(() => getTicket(db, session, tokenFor(UUID_USER_1), 'bad-id'), (error) => error.status === 404);
  });
});
