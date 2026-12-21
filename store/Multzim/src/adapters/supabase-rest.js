export class SupabaseRestError extends Error {
  constructor(message, { status, details } = {}) {
    super(message);
    this.name = 'SupabaseRestError';
    this.status = status;
    this.details = details;
  }
}

export class SupabaseRestClient {
  constructor({ url, anonKey, serviceRoleKey, fetchImpl = fetch }) {
    if (!url || !anonKey) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required');
    this.baseUrl = url.replace(/\/$/, '');
    this.anonKey = anonKey;
    this.serviceRoleKey = serviceRoleKey;
    this.fetchImpl = fetchImpl;
  }

  async rawFetch(url, { method = 'GET', body, headers = {} } = {}) {
    const response = await this.fetchImpl(url, {
      method,
      headers: {
        apikey: this.anonKey,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let payload;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    if (!response.ok) {
      throw new SupabaseRestError(payload?.message || payload?.msg || payload?.error_description || payload?.error || `Supabase request failed (${response.status})`, {
        status: response.status,
        details: payload
      });
    }
    return payload;
  }

  async request(path, { method = 'GET', body, token, headers = {}, query } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    const bearer = token || this.serviceRoleKey || this.anonKey;
    return this.rawFetch(url, {
      method,
      body,
      headers: { Authorization: `Bearer ${bearer}`, ...headers }
    });
  }

  select(table, query, { token } = {}) {
    return this.request(`/rest/v1/${table}`, { query, token });
  }

  insert(table, rows, { token, returning = 'representation' } = {}) {
    return this.request(`/rest/v1/${table}`, {
      method: 'POST',
      body: rows,
      token,
      headers: { Prefer: `return=${returning}` }
    });
  }

  update(table, filter, rows, { token, returning = 'representation' } = {}) {
    return this.request(`/rest/v1/${table}`, {
      method: 'PATCH',
      body: rows,
      token,
      headers: { Prefer: `return=${returning}` },
      query: filter
    });
  }

  delete(table, filter, { token, returning = 'representation' } = {}) {
    return this.request(`/rest/v1/${table}`, {
      method: 'DELETE',
      token,
      headers: { Prefer: `return=${returning}` },
      query: filter
    });
  }

  rpc(name, args, { token } = {}) {
    return this.request(`/rest/v1/rpc/${name}`, { method: 'POST', body: args, token });
  }

  // Supabase Auth (GoTrue) calls. The public anon key is sent as both apikey and
  // Bearer for public endpoints; a user JWT is passed for authenticated calls.
  authRequest(path, { method = 'GET', body, token, query } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    return this.rawFetch(url, {
      method,
      body,
      headers: { Authorization: `Bearer ${token || this.anonKey}` }
    });
  }

  authSignUp(body) {
    return this.authRequest('/auth/v1/signup', { method: 'POST', body });
  }

  authToken(body, grantType) {
    return this.authRequest('/auth/v1/token', {
      method: 'POST',
      body,
      query: { grant_type: grantType }
    });
  }

  authUser(token) {
    return this.authRequest('/auth/v1/user', { token });
  }

  // Self-service update of the authenticated user (e.g. { password }).
  authUpdateUser(token, body) {
    return this.authRequest('/auth/v1/user', { method: 'PUT', body, token });
  }

  // Send a password-recovery email. redirect_to is passed as a query parameter
  // (GoTrue convention) and must be listed in the project's Redirect URLs.
  authRecover(email, redirectTo) {
    return this.authRequest('/auth/v1/recover', {
      method: 'POST',
      body: { email },
      query: redirectTo ? { redirect_to: redirectTo } : undefined
    });
  }

  authLogout(token) {
    return this.authRequest('/auth/v1/logout', { method: 'POST', token });
  }

  adminCreateUser(body) {
    return this.request('/auth/v1/admin/users', {
      method: 'POST',
      body,
      token: this.serviceRoleKey
    });
  }

  async createSignedStorageUrl(bucket, path, expiresIn, { token } = {}) {
    return this.request(`/storage/v1/object/sign/${encodeURIComponent(bucket)}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      body: { expiresIn },
      token: token || this.serviceRoleKey
    });
  }
}
