/**
 * One-time setup: create the default encryption DEKs in Supabase.
 *
 * Usage (Railway, with SUPABASE_* / MASTER_KEY variables set):
 *   railway run node scripts/init-encryption-keys.mjs
 */
import { createClient } from '@supabase/supabase-js';
import { initializeDefaultKeys } from '../src/crypto/encryption.js';

for (const key of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'MASTER_KEY']) {
  if (!process.env[key]) throw new Error(`Missing required env var: ${key}`);
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

// Minimal adapter exposing the select/insert interface expected by encryption.js.
const db = {
  select: async (table, query = {}) => {
    let q = supabase.from(table).select(query.select || '*');
    for (const [key, value] of Object.entries(query)) {
      if (['select', 'limit', 'offset', 'order'].includes(key)) continue;
      if (typeof value === 'string' && value.startsWith('eq.')) {
        q = q.eq(key, value.slice(3));
      } else if (typeof value === 'string' && value.startsWith('is.')) {
        const raw = value.slice(3);
        q = q.is(key, raw === 'null' ? null : raw);
      }
    }
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  },
  insert: async (table, data) => {
    const rows = Array.isArray(data) ? data : [data];
    const { data: result, error } = await supabase.from(table).insert(rows).select();
    if (error) throw error;
    return result;
  }
};

await initializeDefaultKeys(db, process.env.MASTER_KEY);
console.log('Encryption keys initialized');
