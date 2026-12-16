/**
 * Encryption Utilities — Application Layer
 * Handles encryption/decryption of sensitive data using AES-256-GCM
 * Key hierarchy: MASTER_KEY (env) -> KEK -> DEKs (stored encrypted in DB)
 */

import { createCipheriv, createDecipheriv, randomBytes, createHash, timingSafeEqual } from 'node:crypto';

// =====================================================================
// CONFIGURATION
// =====================================================================

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32; // 256 bits
const IV_LENGTH = 12;  // 96 bits for GCM
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 16;
const ITERATIONS = 100000; // PBKDF2 iterations

// Key purposes
export const KeyPurpose = {
  IBAN: 'iban',
  API_KEY: 'api_key',
  WEBHOOK_SECRET: 'webhook_secret',
  PII: 'pii',
  CUSTOM: 'custom'
};

// =====================================================================
// KEY DERIVATION
// =====================================================================

/**
 * Derive Key Encryption Key (KEK) from MASTER_KEY
 * MASTER_KEY must be set in environment (32+ chars, high entropy)
 */
export function deriveKEK(masterKey) {
  if (!masterKey || masterKey.length < 32) {
    throw new Error('MASTER_KEY must be at least 32 characters');
  }
  // Use PBKDF2 with a fixed salt for KEK derivation
  // The salt is not secret; it's for domain separation
  const kekSalt = Buffer.from('alassli-kek-salt-v1', 'utf8');
  return createHash('sha256').update(masterKey).update(kekSalt).digest();
}

/**
 * Generate a new Data Encryption Key (DEK)
 */
export function generateDEK() {
  return randomBytes(KEY_LENGTH);
}

/**
 * Encrypt a DEK with the KEK (for storage in DB)
 * Returns: Buffer containing [salt(16) + iv(12) + ciphertext + authTag(16)]
 */
export function encryptDEK(dek, kek) {
  const salt = randomBytes(SALT_LENGTH);
  // Derive encryption key from KEK + salt
  const derivedKey = createHash('sha256').update(kek).update(salt).digest();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, derivedKey, iv, { authTagLength: AUTH_TAG_LENGTH });
  
  const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
  const authTag = cipher.getAuthTag();
  
  // Format: salt || iv || ciphertext || authTag
  return Buffer.concat([salt, iv, ciphertext, authTag]);
}

/**
 * Decrypt a DEK with the KEK (retrieved from DB)
 */
export function decryptDEK(encryptedDek, kek) {
  if (encryptedDek.length < SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid encrypted DEK format');
  }
  
  const salt = encryptedDek.subarray(0, SALT_LENGTH);
  const iv = encryptedDek.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
  const authTag = encryptedDek.subarray(-AUTH_TAG_LENGTH);
  const ciphertext = encryptedDek.subarray(SALT_LENGTH + IV_LENGTH, -AUTH_TAG_LENGTH);
  
  const derivedKey = createHash('sha256').update(kek).update(salt).digest();
  const decipher = createDecipheriv(ALGORITHM, derivedKey, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);
  
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

// =====================================================================
// DATA ENCRYPTION/DECRYPTION (using DEK)
// =====================================================================

/**
 * Encrypt plaintext data with a DEK
 * Returns: Buffer containing [iv(12) + ciphertext + authTag(16)]
 */
export function encryptData(plaintext, dek) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, dek, iv, { authTagLength: AUTH_TAG_LENGTH });
  
  const data = Buffer.from(plaintext, 'utf8');
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  const authTag = cipher.getAuthTag();
  
  // Format: iv || ciphertext || authTag
  return Buffer.concat([iv, ciphertext, authTag]);
}

/**
 * Decrypt data with a DEK
 */
export function decryptData(encryptedData, dek) {
  if (encryptedData.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid encrypted data format');
  }
  
  const iv = encryptedData.subarray(0, IV_LENGTH);
  const authTag = encryptedData.subarray(-AUTH_TAG_LENGTH);
  const ciphertext = encryptedData.subarray(IV_LENGTH, -AUTH_TAG_LENGTH);
  
  const decipher = createDecipheriv(ALGORITHM, dek, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);
  
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Encrypt JSON object
 */
export function encryptJSON(obj, dek) {
  return encryptData(JSON.stringify(obj), dek);
}

/**
 * Decrypt to JSON object
 */
export function decryptJSON(encryptedData, dek) {
  const plaintext = decryptData(encryptedData, dek);
  return JSON.parse(plaintext);
}

// =====================================================================
// HIGH-LEVEL API (for application use)
// =====================================================================

/**
 * Encryption Service Class
 * Manages KEK, DEK caching, and provides simple encrypt/decrypt methods
 */
export class EncryptionService {
  constructor(masterKey) {
    this.kek = deriveKEK(masterKey);
    this.dekCache = new Map(); // key_id -> { dek, expiresAt }
    this.db = null; // Set via setDB()
  }

  setDB(db) {
    this.db = db;
  }

  /**
   * Get or fetch DEK for a purpose
   */
  async getDEK(keyId) {
    // Check cache first
    const cached = this.dekCache.get(keyId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.dek;
    }

    if (!this.db) {
      throw new Error('Database not configured. Call setDB() first.');
    }

    // Fetch from database
    const result = await this.db.select('encryption_keys', {
      select: 'encrypted_dek,algorithm',
      key_id: `eq.${keyId}`,
      status: 'eq.active'
    });

    if (!result || result.length === 0) {
      throw new Error(`No active DEK found for key_id: ${keyId}`);
    }

    const encryptedDek = Buffer.from(result[0].encrypted_dek, 'base64');
    const dek = decryptDEK(encryptedDek, this.kek);

    // Cache for 5 minutes
    this.dekCache.set(keyId, { dek, expiresAt: Date.now() + 5 * 60 * 1000 });
    return dek;
  }

  /**
   * Encrypt data for a specific purpose (key_id)
   */
  async encrypt(keyId, plaintext) {
    const dek = await this.getDEK(keyId);
    const encrypted = encryptData(plaintext, dek);
    return encrypted.toString('base64'); // Return base64 for storage
  }

  /**
   * Decrypt data for a specific purpose
   */
  async decrypt(keyId, encryptedBase64) {
    const dek = await this.getDEK(keyId);
    const encrypted = Buffer.from(encryptedBase64, 'base64');
    return decryptData(encrypted, dek);
  }

  /**
   * Encrypt JSON for a specific purpose
   */
  async encryptJSON(keyId, obj) {
    return this.encrypt(keyId, JSON.stringify(obj));
  }

  /**
   * Decrypt JSON for a specific purpose
   */
  async decryptJSON(keyId, encryptedBase64) {
    const plaintext = await this.decrypt(keyId, encryptedBase64);
    return JSON.parse(plaintext);
  }

  /**
   * Create a new DEK and store it encrypted in DB
   * Only platform staff should call this
   */
  async createDEK(keyId, keyPurpose, metadata = {}) {
    if (!this.db) throw new Error('Database not configured');
    
    const dek = generateDEK();
    const encryptedDek = encryptDEK(dek, this.kek);
    
    await this.db.insert('encryption_keys', {
      key_id: keyId,
      key_purpose: keyPurpose,
      encrypted_dek: encryptedDek.toString('base64'),
      algorithm: ALGORITHM,
      status: 'active',
      metadata
    });
    
    // Cache immediately
    this.dekCache.set(keyId, { dek, expiresAt: Date.now() + 5 * 60 * 1000 });
    
    return dek;
  }

  /**
   * Rotate a DEK (create new version, mark old as retired)
   */
  async rotateDEK(keyId, keyPurpose, metadata = {}) {
    if (!this.db) throw new Error('Database not configured');
    
    // Get current key
    const current = await this.db.select('encryption_keys', {
      select: 'id',
      key_id: `eq.${keyId}`,
      status: 'eq.active'
    });
    
    const rotatedFrom = current?.[0]?.id;
    
    // Mark old as retired
    if (rotatedFrom) {
      await this.db.update('encryption_keys', { key_id: `eq.${keyId}` }, {
        status: 'retired',
        retired_at: new Date().toISOString()
      });
    }
    
    // Create new DEK with same key_id but new internal id
    const newKeyId = `${keyId}-v${Date.now()}`;
    const dek = generateDEK();
    const encryptedDek = encryptDEK(dek, this.kek);
    
    await this.db.insert('encryption_keys', {
      key_id: newKeyId,
      key_purpose: keyPurpose,
      encrypted_dek: encryptedDek.toString('base64'),
      algorithm: ALGORITHM,
      status: 'active',
      rotated_from: rotatedFrom,
      metadata
    });
    
    // Update cache
    this.dekCache.set(newKeyId, { dek, expiresAt: Date.now() + 5 * 60 * 1000 });
    this.dekCache.delete(keyId);
    
    return { newKeyId, dek };
  }

  /**
   * Clear DEK cache (call after key rotation)
   */
  clearCache() {
    this.dekCache.clear();
  }
}

// =====================================================================
// FIELD-LEVEL ENCRYPTION HELPERS (for specific models)
// =====================================================================

/**
 * Encrypt vendor IBAN and account holder name
 */
export async function encryptVendorBankDetails(encryptionService, vendorOnboardingId, bankDetails) {
  const { iban, accountHolderName } = bankDetails;
  const updates = {};
  
  if (iban) {
    updates.iban_encrypted = await encryptionService.encrypt('iban-v1', iban);
    updates.iban_key_id = 'iban-v1';
  }
  if (accountHolderName) {
    updates.account_holder_name_encrypted = await encryptionService.encrypt('iban-v1', accountHolderName);
    updates.account_holder_name_key_id = 'iban-v1';
  }
  
  return updates;
}

/**
 * Decrypt vendor bank details
 */
export async function decryptVendorBankDetails(encryptionService, vendorOnboarding) {
  const result = {};
  
  if (vendorOnboarding.iban_encrypted) {
    result.iban = await encryptionService.decrypt(
      vendorOnboarding.iban_key_id || 'iban-v1',
      vendorOnboarding.iban_encrypted
    );
  }
  if (vendorOnboarding.account_holder_name_encrypted) {
    result.accountHolderName = await encryptionService.decrypt(
      vendorOnboarding.account_holder_name_key_id || 'iban-v1',
      vendorOnboarding.account_holder_name_encrypted
    );
  }
  
  return result;
}

/**
 * Encrypt external credential (API key, webhook secret, etc.)
 */
export async function encryptExternalCredential(
  encryptionService,
  organizationId,
  vendorId,
  serviceName,
  credentialType,
  credentialValue,
  metadata = {}
) {
  const keyId = `${credentialType}-v1`;
  const encryptedValue = await encryptionService.encrypt(keyId, credentialValue);
  const encryptedMetadata = metadata ? await encryptionService.encryptJSON(keyId, metadata) : null;
  
  return {
    organization_id: organizationId,
    vendor_id: vendorId,
    service_name: serviceName,
    credential_type: credentialType,
    key_id: keyId,
    encrypted_value: encryptedValue,
    encrypted_metadata: encryptedMetadata,
    description: metadata.description
  };
}

/**
 * Decrypt external credential
 */
export async function decryptExternalCredential(encryptionService, credential) {
  const value = await encryptionService.decrypt(credential.key_id, credential.encrypted_value);
  let metadata = null;
  if (credential.encrypted_metadata) {
    metadata = await encryptionService.decryptJSON(credential.key_id, credential.encrypted_metadata);
  }
  return { ...credential, decrypted_value: value, decrypted_metadata: metadata };
}

// =====================================================================
// AUDIT LOGGING
// =====================================================================

export async function logEncryptionAction(db, action, keyId, keyPurpose, options = {}) {
  await db.insert('encryption_audit_log', {
    actor_id: options.actorId || null,
    action,
    key_id: keyId,
    key_purpose: keyPurpose,
    target_type: options.targetType || null,
    target_id: options.targetId || null,
    success: options.success !== false,
    error_message: options.errorMessage || null,
    ip_address: options.ipAddress || null,
    user_agent: options.userAgent || null
  });
}

// =====================================================================
// INITIALIZATION HELPER
// =====================================================================

/**
 * Initialize default encryption keys (run once on setup)
 */
export async function initializeDefaultKeys(db, masterKey) {
  const service = new EncryptionService(masterKey);
  service.setDB(db);
  
  const defaultKeys = [
    { keyId: 'iban-v1', purpose: KeyPurpose.IBAN, metadata: { description: 'Vendor IBAN and bank details' } },
    { keyId: 'api_key-v1', purpose: KeyPurpose.API_KEY, metadata: { description: 'External API keys' } },
    { keyId: 'webhook_secret-v1', purpose: KeyPurpose.WEBHOOK_SECRET, metadata: { description: 'Webhook secrets from payment providers' } },
    { keyId: 'pii-v1', purpose: KeyPurpose.PII, metadata: { description: 'Personally identifiable information' } }
  ];
  
  for (const { keyId, purpose, metadata } of defaultKeys) {
    const existing = await db.select('encryption_keys', {
      select: 'id',
      key_id: `eq.${keyId}`
    });
    
    if (!existing || existing.length === 0) {
      await service.createDEK(keyId, purpose, metadata);
      console.log(`Created encryption key: ${keyId} (${purpose})`);
    }
  }
  
  return service;
}

// Export singleton getter (initialize once in app startup)
let encryptionServiceInstance = null;

export function getEncryptionService(masterKey, db) {
  if (!encryptionServiceInstance) {
    if (!masterKey) throw new Error('MASTER_KEY required for first initialization');
    encryptionServiceInstance = new EncryptionService(masterKey);
    if (db) encryptionServiceInstance.setDB(db);
  }
  return encryptionServiceInstance;
}

export function resetEncryptionService() {
  encryptionServiceInstance = null;
}