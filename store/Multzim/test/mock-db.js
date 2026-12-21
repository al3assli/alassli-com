/**
 * In-memory SupabaseRestClient mock for route tests.
 * Supports: authUser, adminCreateUser, authToken, authLogout,
 * select/insert/update with eq./in. filters, order, limit, offset, and rpc.
 */

import { randomUUID } from 'node:crypto';

export function createMockDb(initial = {}) {
  const state = {
    profiles: [],
    organizations: [],
    organization_members: [],
    subscription_plans: [{ id: 'plan-starter', code: 'starter_monthly' }],
    organization_subscriptions: [],
    platform_roles: [],
    invoices: [],
    invoice_items: [],
    conversations: [],
    conversation_members: [],
    messages: [],
    support_tickets: [],
    registration_requests: [],
    vendors: [],
    developer_proofs: [],
    auth_users: new Map(),
    passwords: new Map(),
    sessions: new Map(),
    ...initial
  };

  let seq = 0;
  let invoiceSeq = 0;
  // Production ids are UUIDs (auth.users.id, gen_random_uuid() defaults),
  // so the mock generates UUID-shaped ids to exercise the same validation.
  const nextId = () => randomUUID();

  function matchesFilter(row, filter) {
    if (!filter) return true;
    for (const [key, value] of Object.entries(filter)) {
      const raw = String(value);
      if (raw.startsWith('eq.')) {
        if (String(row[key]) !== raw.slice(3)) return false;
      } else if (raw.startsWith('in.')) {
        const set = new Set(raw.slice(3).replace(/^\(|\)$/g, '').split(','));
        if (!set.has(String(row[key]))) return false;
      }
    }
    return true;
  }

  function applyQuery(rows, query) {
    let out = [...rows];
    for (const [key, value] of Object.entries(query || {})) {
      if (['select', 'limit', 'offset', 'order'].includes(key)) continue;
      const raw = String(value);
      if (raw.startsWith('eq.')) out = out.filter((row) => String(row[key]) === raw.slice(3));
      else if (raw.startsWith('in.')) {
        const set = new Set(raw.slice(3).replace(/^\(|\)$/g, '').split(','));
        out = out.filter((row) => set.has(String(row[key])));
      }
    }
    if (query?.order) {
      const [field, dir] = String(query.order).split('.');
      out.sort((a, b) => {
        const av = a[field];
        const bv = b[field];
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    if (query?.offset !== undefined) out = out.slice(Number(query.offset));
    if (query?.limit !== undefined) out = out.slice(0, Number(query.limit));
    return out;
  }

  return {
    state,
    nextId,

    async authUser(token) {
      const user = state.sessions.get(token);
      if (!user) throw Object.assign(new Error('invalid token'), { status: 401 });
      return { user };
    },

    async adminCreateUser(body) {
      const email = String(body.email).toLowerCase();
      if (state.auth_users.has(email)) {
        throw Object.assign(new Error('A user with this email address has already been registered'), { status: 422 });
      }
      const user = { id: body.id || nextId('user'), email };
      state.auth_users.set(email, user);
      state.passwords.set(email, String(body.password));
      state.sessions.set(`token-${user.id}`, user);
      // Emulate the on_auth_user_created trigger (handle_new_user)
      if (!state.profiles.some((p) => p.id === user.id)) {
        state.profiles.push({
          id: user.id,
          display_name: body.user_metadata?.full_name || email,
          email,
          locale: 'ar',
          account_status: 'active'
        });
      }
      return { user };
    },

    async authToken(body, grantType) {
      if (grantType === 'password') {
        const email = String(body.email).toLowerCase();
        const user = state.auth_users.get(email);
        if (!user || state.passwords.get(email) !== String(body.password)) {
          throw Object.assign(new Error('Invalid login credentials'), { status: 400, details: { error_code: 'invalid_credentials' } });
        }
        const token = `token-${user.id}`;
        state.sessions.set(token, user);
        return { access_token: token, refresh_token: `refresh-${user.id}`, expires_in: 3600, token_type: 'bearer', user };
      }
      if (grantType === 'refresh_token') {
        const userId = String(body.refresh_token).replace(/^refresh-/, '');
        const user = [...state.auth_users.values()].find((u) => u.id === userId);
        if (!user) throw Object.assign(new Error('Invalid Refresh Token'), { status: 400 });
        const token = `token-${user.id}-r${++seq}`;
        state.sessions.set(token, user);
        return { access_token: token, refresh_token: `refresh-${user.id}`, expires_in: 3600, token_type: 'bearer', user };
      }
      throw new Error(`unsupported grant type: ${grantType}`);
    },

    async authLogout(token) {
      state.sessions.delete(token);
      return { message: 'Logout succeeded' };
    },

    async authUpdateUser(token, body) {
      const user = state.sessions.get(token);
      if (!user) throw Object.assign(new Error('invalid token'), { status: 401 });
      if (body && body.password !== undefined) state.passwords.set(user.email, String(body.password));
      return { id: user.id, email: user.email };
    },

    async authRecover(email, redirectTo) {
      state.recoverCalls = state.recoverCalls || [];
      state.recoverCalls.push({ email, redirectTo });
      if (state.recoverError) throw state.recoverError;
      return {};
    },

    async select(table, query) {
      return applyQuery(state[table] || [], query);
    },

    async insert(table, data) {
      const rows = Array.isArray(data) ? data : [data];
      const withIds = rows.map((row) => ({
        ...row,
        id: row.id || nextId(table),
        created_at: row.created_at || new Date().toISOString(),
        updated_at: row.updated_at || new Date().toISOString()
      }));
      state[table] = [...(state[table] || []), ...withIds];
      return Array.isArray(data) ? withIds : withIds[0];
    },

    async update(table, filter, data) {
      const rows = state[table] || [];
      const updated = [];
      state[table] = rows.map((row) => {
        if (!matchesFilter(row, filter)) return row;
        const next = { ...row, ...data, updated_at: new Date().toISOString() };
        updated.push(next);
        return next;
      });
      return updated;
    },

    async rpc(name) {
      if (name === 'next_invoice_number') return `INV-20261221-${String(++invoiceSeq).padStart(6, '0')}`;
      if (name === 'is_platform_staff') return false;
      return null;
    }
  };
}

export function makeReq(body) {
  const data = Buffer.from(JSON.stringify(body ?? {}));
  return {
    headers: {},
    async *[Symbol.asyncIterator]() {
      yield data;
    }
  };
}

export function makeUrl(path = '/api/v1') {
  return new URL(path, 'http://localhost');
}
