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

  async request(path, { method = 'GET', body, token, headers = {}, query } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    const bearer = token || this.serviceRoleKey || this.anonKey;
    const response = await this.fetchImpl(url, {
      method,
      headers: {
        apikey: this.anonKey,
        Authorization: `Bearer ${bearer}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let payload;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    if (!response.ok) {
      throw new SupabaseRestError(payload?.message || payload?.error_description || `Supabase request failed (${response.status})`, {
        status: response.status,
        details: payload
      });
    }
    return payload;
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

  rpc(name, args, { token } = {}) {
    return this.request(`/rest/v1/rpc/${name}`, { method: 'POST', body: args, token });
  }

  async createSignedStorageUrl(bucket, path, expiresIn, { token } = {}) {
    return this.request(`/storage/v1/object/sign/${encodeURIComponent(bucket)}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      body: { expiresIn },
      token: token || this.serviceRoleKey
    });
  }
}
