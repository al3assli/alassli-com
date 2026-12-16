/**
 * Encryption Module Tests
 * Run with: npm test
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { 
  deriveKEK, 
  generateDEK, 
  encryptDEK, 
  decryptDEK, 
  encryptData, 
  decryptData, 
  encryptJSON, 
  decryptJSON,
  EncryptionService,
  KeyPurpose
} from "../src/crypto/encryption.js";

// ============================================================
// MOCK DATABASE
// =====================================================================
function createMockDB() {
  const tables = new Map();
  return {
    select: async (table, query) => {
      const data = tables.get(table) || [];
      let results = [...data];
      if (query) {
        Object.entries(query).forEach(([key, value]) => {
          if (["select", "limit", "offset", "order"].includes(key)) return;
          if (value?.startsWith("eq.")) results = results.filter(r => String(r[key]) === value.slice(3));
        });
      }
      return results;
    },
    insert: async (table, data, options) => {
      const rows = Array.isArray(data) ? data : [data];
      const existing = tables.get(table) || [];
      const newRows = rows.map((r, i) => ({ ...r, id: r.id || `test-${table}-${Date.now()}-${i}` }));
      tables.set(table, [...existing, ...newRows]);
      return options?.returning === "representation" ? newRows : newRows;
    },
    update: async (table, filter, data, options) => {
      const rows = tables.get(table) || [];
      const filterKey = Object.keys(filter)[0];
      const filterValue = filter[filterKey].split(".").slice(1).join(".");
      let updated = [];
      const newRows = rows.map(row => {
        if (String(row[filterKey]) === filterValue) {
          updated.push({ ...row, ...data });
          return { ...row, ...data };
        }
        return row;
      });
      tables.set(table, newRows);
      return options?.returning === "representation" ? updated : updated;
    }
  };
}

// ============================================================
// TESTS
// ============================================================
describe("Encryption Module", () => {
  const MASTER_KEY = "test-master-key-32-characters-minimum-length!";
  const KEK = deriveKEK(MASTER_KEY);

  describe("Key Derivation", () => {
    it("should derive consistent KEK from same master key", () => {
      const kek1 = deriveKEK(MASTER_KEY);
      const kek2 = deriveKEK(MASTER_KEY);
      assert.deepStrictEqual(kek1, kek2);
      assert.strictEqual(kek1.length, 32);
    });

    it("should derive different KEK for different master keys", () => {
      const kek1 = deriveKEK(MASTER_KEY);
      const kek2 = deriveKEK("different-master-key-32-characters-min!");
      assert.notDeepStrictEqual(kek1, kek2);
    });

    it("should throw for short master key", () => {
      assert.throws(() => deriveKEK("short"), /MASTER_KEY must be at least 32 characters/);
    });
  });

  describe("DEK Generation", () => {
    it("should generate 32-byte keys", () => {
      const dek = generateDEK();
      assert.strictEqual(dek.length, 32);
    });

    it("should generate unique keys", () => {
      const dek1 = generateDEK();
      const dek2 = generateDEK();
      assert.notDeepStrictEqual(dek1, dek2);
    });
  });

  describe("DEK Encryption/Decryption", () => {
    it("should encrypt and decrypt DEK", () => {
      const dek = generateDEK();
      const encrypted = encryptDEK(dek, KEK);
      const decrypted = decryptDEK(encrypted, KEK);
      assert.deepStrictEqual(decrypted, dek);
    });

    it("should produce different ciphertext each time", () => {
      const dek = generateDEK();
      const encrypted1 = encryptDEK(dek, KEK);
      const encrypted2 = encryptDEK(dek, KEK);
      assert.notDeepStrictEqual(encrypted1, encrypted2);
    });

    it("should fail with wrong KEK", () => {
      const dek = generateDEK();
      const encrypted = encryptDEK(dek, KEK);
      const wrongKek = deriveKEK("wrong-master-key-32-characters-minimum!");
      assert.throws(() => decryptDEK(encrypted, wrongKek));
    });

    it("should fail with corrupted data", () => {
      const dek = generateDEK();
      const encrypted = encryptDEK(dek, KEK);
      encrypted[0] ^= 0xFF; // Corrupt first byte
      assert.throws(() => decryptDEK(encrypted, KEK));
    });
  });

  describe("Data Encryption/Decryption", () => {
    const dek = generateDEK();

    it("should encrypt and decrypt string data", () => {
      const plaintext = "سري للغاية: IBAN SA1234567890123456789012";
      const encrypted = encryptData(plaintext, dek);
      const decrypted = decryptData(encrypted, dek);
      assert.strictEqual(decrypted, plaintext);
    });

    it("should encrypt and decrypt JSON", () => {
      const obj = { iban: "SA123", holder: "أحمد محمد", bank: "بنك الرياض" };
      const encrypted = encryptJSON(obj, dek);
      const decrypted = decryptJSON(encrypted, dek);
      assert.deepStrictEqual(decrypted, obj);
    });

    it("should produce different ciphertext each time", () => {
      const plaintext = "test data";
      const encrypted1 = encryptData(plaintext, dek);
      const encrypted2 = encryptData(plaintext, dek);
      assert.notDeepStrictEqual(encrypted1, encrypted2);
    });

    it("should fail with wrong DEK", () => {
      const plaintext = "test";
      const encrypted = encryptData(plaintext, dek);
      const wrongDek = generateDEK();
      assert.throws(() => decryptData(encrypted, wrongDek));
    });

    it("should fail with corrupted data", () => {
      const encrypted = encryptData("test", dek);
      encrypted[0] ^= 0xFF;
      assert.throws(() => decryptData(encrypted, dek));
    });

    it("should handle empty string", () => {
      const encrypted = encryptData("", dek);
      const decrypted = decryptData(encrypted, dek);
      assert.strictEqual(decrypted, "");
    });

    it("should handle Unicode/Arabic text", () => {
      const arabicText = "بيانات حساسة: رقم الحساب الدولي SA1234567890";
      const encrypted = encryptData(arabicText, dek);
      const decrypted = decryptData(encrypted, dek);
      assert.strictEqual(decrypted, arabicText);
    });
  });

  describe("EncryptionService", () => {
    let mockDb;
    let service;

    beforeEach(() => {
      mockDb = createMockDB();
      service = new EncryptionService(MASTER_KEY);
      service.setDB(mockDb);
    });

    afterEach(() => {
      service.clearCache();
    });

    it("should create and retrieve DEK", async () => {
      const dek = await service.createDEK('test-key-v1', 'pii', { description: 'Test key' });
      assert.strictEqual(dek.length, 32);
      
      // Retrieve from cache
      const cached = await service.getDEK('test-key-v1');
      assert.deepStrictEqual(cached, dek);
    });

    it("should encrypt and decrypt using key_id", async () => {
      await service.createDEK('iban-v1', 'iban');
      
      const plaintext = "SA1234567890123456789012";
      const encryptedB64 = await service.encrypt('iban-v1', plaintext);
      const decrypted = await service.decrypt('iban-v1', encryptedB64);
      
      assert.strictEqual(decrypted, plaintext);
    });

    it("should encrypt and decrypt JSON", async () => {
      await service.createDEK('pii-v1', 'pii');
      
      const obj = { iban: "SA123", name: "أحمد" };
      const encryptedB64 = await service.encryptJSON('pii-v1', obj);
      const decrypted = await service.decryptJSON('pii-v1', encryptedB64);
      
      assert.deepStrictEqual(decrypted, obj);
    });

    it("should throw for non-existent key", async () => {
      await assert.rejects(
        service.getDEK('non-existent'),
        /No active DEK found/
      );
    });

    it("should rotate keys", async () => {
      await service.createDEK('rotate-test', 'api_key');
      
      const { newKeyId, dek } = await service.rotateDEK('rotate-test', 'api_key', { rotated: true });
      
      assert.ok(newKeyId.startsWith('rotate-test-v'));
      assert.strictEqual(dek.length, 32);
      
      // Old key should be retired (not in cache)
      // New key should work
      const encrypted = await service.encrypt(newKeyId, 'test');
      const decrypted = await service.decrypt(newKeyId, encrypted);
      assert.strictEqual(decrypted, 'test');
    });

    it("should clear cache", async () => {
      await service.createDEK('cache-test', 'pii');
      service.clearCache();
      // Should still work (fetches from DB)
      const dek = await service.getDEK('cache-test');
      assert.strictEqual(dek.length, 32);
    });
  });

  describe("KeyPurpose Constants", () => {
    it("should have expected purposes", () => {
      assert.strictEqual(KeyPurpose.IBAN, 'iban');
      assert.strictEqual(KeyPurpose.API_KEY, 'api_key');
      assert.strictEqual(KeyPurpose.WEBHOOK_SECRET, 'webhook_secret');
      assert.strictEqual(KeyPurpose.PII, 'pii');
      assert.strictEqual(KeyPurpose.CUSTOM, 'custom');
    });
  });
});

// Export for test runner
export {};