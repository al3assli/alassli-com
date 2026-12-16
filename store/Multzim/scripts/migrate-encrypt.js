/**
 * Migration Script: Encrypt Existing Plaintext Sensitive Data
 * Run AFTER deploying encryption layer and application code
 * 
 * Usage:
 *   MASTER_KEY=your-master-key node scripts/migrate-encrypt.js
 * 
 * This script:
 * 1. Reads plaintext IBAN, account_holder_name, vat_certificate_path, commercial_registration_number
 * 2. Encrypts them using the encryption service
 * 3. Writes to encrypted columns
 * 4. Verifies decryption
 * 5. Optionally drops plaintext columns (after manual verification)
 */

import { createClient } from '@supabase/supabase-js';
import { EncryptionService, initializeDefaultKeys, logEncryptionAction } from '../src/crypto/encryption.js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MASTER_KEY = process.env.MASTER_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !MASTER_KEY) {
  console.error('Missing required environment variables:');
  console.error('  SUPABASE_URL');
  console.error('  SUPABASE_SERVICE_ROLE_KEY');
  console.error('  MASTER_KEY (32+ chars, high entropy)');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

// Mock DB adapter for encryption service
const db = {
  select: async (table, query) => {
    let q = supabase.from(table).select(query.select || '*');
    if (query) {
      Object.entries(query).forEach(([key, value]) => {
        if (['select', 'limit', 'offset', 'order'].includes(key)) return;
        if (value?.startsWith('eq.')) q = q.eq(key, value.slice(3));
        else if (value?.startsWith('gte.')) q = q.gte(key, value.slice(4));
        else if (value?.startsWith('lte.')) q = q.lte(key, value.slice(4));
        else if (value?.startsWith('is.')) q = q.is(key, value.slice(3) === 'null' ? null : value.slice(3));
      });
    }
    if (query?.limit) q = q.limit(query.limit);
    if (query?.offset) q = q.range(query.offset, query.offset + (query.limit || 50) - 1);
    if (query?.order) {
      const [field, dir] = query.order.split('.');
      q = q.order(field, { ascending: dir === 'asc' });
    }
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  },
  insert: async (table, data, options) => {
    const rows = Array.isArray(data) ? data : [data];
    const { data: result, error } = await supabase.from(table).insert(rows).select();
    if (error) throw error;
    return options?.returning === 'representation' ? result : result;
  },
  update: async (table, filter, data, options) => {
    let q = supabase.from(table).update(data);
    Object.entries(filter).forEach(([key, value]) => {
      if (value?.startsWith('eq.')) q = q.eq(key, value.slice(3));
    });
    const { data: result, error } = await q.select();
    if (error) throw error;
    return options?.returning === 'representation' ? result : result;
  }
};

async function migrateVendorOnboarding(encryptionService) {
  console.log('\n=== Migrating vendor_onboarding ===');
  
  // Fetch all vendors with plaintext sensitive data
  const vendors = await db.select('vendor_onboarding', {
    select: 'id,iban,account_holder_name,vat_certificate_path,commercial_registration_number',
    // Only migrate rows that have plaintext but no encrypted version
    // This is a simplification; in production use a more precise filter
  });
  
  console.log(`Found ${vendors.length} vendor onboarding records`);
  
  let migrated = 0;
  let skipped = 0;
  let errors = 0;
  
  for (const v of vendors) {
    try {
      const updates = {};
      let hasUpdates = false;
      
      if (v.iban && !v.iban_encrypted) {
        updates.iban_encrypted = await encryptionService.encrypt('iban-v1', v.iban);
        updates.iban_key_id = 'iban-v1';
        hasUpdates = true;
      }
      if (v.account_holder_name && !v.account_holder_name_encrypted) {
        updates.account_holder_name_encrypted = await encryptionService.encrypt('iban-v1', v.account_holder_name);
        updates.account_holder_name_key_id = 'iban-v1';
        hasUpdates = true;
      }
      if (v.vat_certificate_path && !v.vat_certificate_path_encrypted) {
        updates.vat_certificate_path_encrypted = await encryptionService.encrypt('pii-v1', v.vat_certificate_path);
        updates.vat_certificate_path_key_id = 'pii-v1';
        hasUpdates = true;
      }
      if (v.commercial_registration_number && !v.commercial_registration_encrypted) {
        updates.commercial_registration_encrypted = await encryptionService.encrypt('pii-v1', v.commercial_registration_number);
        updates.commercial_registration_key_id = 'pii-v1';
        hasUpdates = true;
      }
      
      if (hasUpdates) {
        await db.update('vendor_onboarding', { id: `eq.${v.id}` }, updates);
        await logEncryptionAction(db, 'encrypt', 'iban-v1', 'iban', {
          targetType: 'vendor_onboarding',
          targetId: v.id,
          success: true
        });
        migrated++;
        console.log(`  ✓ Migrated vendor_onboarding ${v.id}`);
      } else {
        skipped++;
      }
    } catch (err) {
      errors++;
      console.error(`  ✗ Failed vendor_onboarding ${v.id}:`, err.message);
      await logEncryptionAction(db, 'encrypt', 'iban-v1', 'iban', {
        targetType: 'vendor_onboarding',
        targetId: v.id,
        success: false,
        errorMessage: err.message
      });
    }
  }
  
  console.log(`Results: ${migrated} migrated, ${skipped} skipped, ${errors} errors`);
  return { migrated, skipped, errors };
}

async function migratePaymentMethods(encryptionService) {
  console.log('\n=== Migrating payment_methods metadata ===');
  
  const methods = await db.select('payment_methods', {
    select: 'id,metadata',
    // Only where metadata has sensitive fields but no encrypted version
  });
  
  console.log(`Found ${methods.length} payment methods`);
  
  let migrated = 0;
  
  for (const m of methods) {
    // Check if metadata contains sensitive fields that should be encrypted
    const sensitiveFields = ['iban', 'account_number', 'routing_number', 'card_number', 'cvv'];
    const hasSensitive = m.metadata && sensitiveFields.some(f => f in m.metadata);
    
    if (hasSensitive && !m.metadata_encrypted) {
      try {
        const encrypted = await encryptionService.encryptJSON('pii-v1', m.metadata);
        await db.update('payment_methods', { id: `eq.${m.id}` }, {
          metadata_encrypted: encrypted,
          metadata_key_id: 'pii-v1'
        });
        migrated++;
        console.log(`  ✓ Migrated payment_method ${m.id}`);
      } catch (err) {
        console.error(`  ✗ Failed payment_method ${m.id}:`, err.message);
      }
    }
  }
  
  console.log(`Migrated ${migrated} payment methods`);
  return { migrated };
}

async function verifyMigration(encryptionService) {
  console.log('\n=== Verifying Migration ===');
  
  // Test decrypt a few records
  const vendors = await db.select('vendor_onboarding', {
    select: 'id,iban_encrypted,iban_key_id,account_holder_name_encrypted,account_holder_name_key_id',
    iban_encrypted: 'not.is.null',
    limit: 5
  });
  
  console.log(`Verifying ${vendors.length} sample records...`);
  
  for (const v of vendors) {
    try {
      if (v.iban_encrypted) {
        const iban = await encryptionService.decrypt(v.iban_key_id, v.iban_encrypted);
        console.log(`  ✓ vendor_onboarding ${v.id}: IBAN decrypts to ${iban.length} chars`);
      }
      if (v.account_holder_name_encrypted) {
        const name = await encryptionService.decrypt(v.account_holder_name_key_id, v.account_holder_name_encrypted);
        console.log(`  ✓ vendor_onboarding ${v.id}: Name decrypts to ${name.length} chars`);
      }
    } catch (err) {
      console.error(`  ✗ vendor_onboarding ${v.id}: Verification failed:`, err.message);
    }
  }
}

async function main() {
  console.log('Starting encryption migration...');
  console.log('MASTER_KEY:', MASTER_KEY ? `${MASTER_KEY.length} chars` : 'MISSING');
  
  // Initialize encryption service
  const encryptionService = await initializeDefaultKeys(db, MASTER_KEY);
  
  // Run migrations
  const results = {
    vendorOnboarding: await migrateVendorOnboarding(encryptionService),
    paymentMethods: await migratePaymentMethods(encryptionService)
  };
  
  // Verify
  await verifyMigration(encryptionService);
  
  console.log('\n=== Migration Complete ===');
  console.log('Results:', JSON.stringify(results, null, 2));
  console.log('\nNext steps:');
  console.log('1. Verify application works with encrypted columns');
  console.log('2. Update application code to use encrypted fields');
  console.log('3. After verification, run DROP COLUMN for plaintext fields:');
  console.log('   ALTER TABLE vendor_onboarding DROP COLUMN iban, DROP COLUMN account_holder_name, DROP COLUMN vat_certificate_path, DROP COLUMN commercial_registration_number;');
  console.log('   ALTER TABLE payment_methods DROP COLUMN metadata;');
  
  process.exit(results.vendorOnboarding.errors > 0 ? 1 : 0);
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});