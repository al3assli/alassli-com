export function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

export async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('body must be an object');
    }
    return parsed;
  } catch (error) {
    throw Object.assign(new Error(`invalid JSON body: ${error.message}`), { status: 400, code: 'INVALID_JSON' });
  }
}

export function authToken(req) {
  const value = req.headers.authorization || '';
  return value.startsWith('Bearer ') ? value.slice(7).trim() || undefined : undefined;
}

export function fail(message, status = 400, code = 'BAD_REQUEST') {
  throw Object.assign(new Error(message), { status, code });
}

export function requireFields(body, fields) {
  for (const field of fields) {
    const value = body?.[field];
    if (typeof value !== 'string' || !value.trim()) fail(`${field} is required`, 400, 'VALIDATION_ERROR');
  }
}

export function parsePagination(url, { defaultLimit = 50, maxLimit = 200 } = {}) {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || defaultLimit), 1), maxLimit);
  const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
  return { limit, offset };
}
