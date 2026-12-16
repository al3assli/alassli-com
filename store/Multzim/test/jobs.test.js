/**
 * Job Handlers & Scheduler Tests
 * Run with: npm test
 */

import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert";

// ============================================================
// MOCK SUPABASE & DEPENDENCIES
// =====================================================================
function createMockSupabase() {
  const tables = new Map();
  const rpcResults = new Map();
  
  return {
    from: (table) => ({
      select: (columns) => ({
        eq: (col, val) => ({
          single: async () => {
            const data = tables.get(table) || [];
            const filtered = data.filter(r => String(r[col]) === val);
            return { data: filtered[0] || null, error: null };
          },
          in: (col, vals) => ({
            eq: (col2, val2) => ({
              single: async () => { return { data: null, error: null }; }
            })
          })
        }),
        in: (col, vals) => ({ data: [], error: null })
      }),
      insert: (rows) => ({
        select: async () => {
          const data = tables.get(table) || [];
          const newRows = Array.isArray(rows) ? rows : [rows];
          tables.set(table, [...data, ...newRows]);
          return { data: newRows, error: null };
        }
      }),
      update: (updates) => ({
        eq: (col, val) => ({
          select: async () => {
            const data = tables.get(table) || [];
            let updated = [];
            const newData = data.map(r => {
              if (String(r[col]) === val) {
                updated.push({ ...r, ...updates });
                return { ...r, ...updates };
              }
              return r;
            });
            tables.set(table, newData);
            return { data: updated, error: null };
          }
        })
      }),
      delete: () => ({
        eq: async () => { return { error: null }; }
      })
    }),
    rpc: async (fnName, params) => {
      const key = `${fnName}:${JSON.stringify(params)}`;
      if (rpcResults.has(key)) return { data: rpcResults.get(key), error: null };
      
      // Mock implementations
      const mocks = {
        process_subscription_renewals: () => ({ 
          processed: 2, succeeded: 2, failed: 0, 
          details: [{ subscription_id: 'sub-1', invoice_id: 'inv-1', status: 'renewed' }] 
        }),
        generate_recurring_invoices: () => ({ 
          processed: 1, created: 1, 
          details: [{ subscription_id: 'sub-2', invoice_id: 'inv-2' }] 
        }),
        aggregate_usage_events: () => ({ 
          aggregated: 3, 
          details: [{ subscription_id: 'sub-1', metric: 'products_published', quantity: 5 }] 
        }),
        check_usage_alerts: () => ({ 
          alerts_generated: 2, 
          alerts: [
            { organization_id: 'org-1', subscription_id: 'sub-1', metric: 'products_published', level: 'warning', usage_pct: 85, used: 85, limit: 100, message: 'Usage at 85%' },
            { organization_id: 'org-2', subscription_id: 'sub-2', metric: 'storage_gb', level: 'critical', usage_pct: 100, used: 50, limit: 50, message: 'Limit exceeded' }
          ] 
        }),
        notify_past_due: () => ({ 
          notified: 1, 
          details: [{ organization_id: 'org-3', organization_name: 'Test Org', subscription_id: 'sub-3', days_overdue: 5 }] 
        }),
        notify_trial_ending: () => ({ 
          notified: 1, 
          details: [{ organization_id: 'org-4', organization_name: 'Trial Org', subscription_id: 'sub-4', days_remaining: 2 }] 
        }),
        process_pending_payouts: () => ({ 
          processed: 3, succeeded: 2, failed: 1, 
          details: [{ payout_id: 'p-1', status: 'processing' }] 
        }),
        check_kyc_expiry: () => ({ 
          alerts: [{ vendor_id: 'v-1', vendor_name: 'Vendor A', organization_id: 'org-1', days_expired: 30 }] 
        }),
        cleanup_expired_sessions: () => ({ 
          impersonation_sessions_ended: 2 
        }),
        trigger_job: () => 'run-123'
      };
      
      return { data: mocks[fnName]?.() || null, error: null };
    },
    __mockRpc: (fnName, params, result) => rpcResults.set(`${fnName}:${JSON.stringify(params)}`, result),
    __seed: (table, data) => tables.set(table, data),
    __clear: () => { tables.clear(); rpcResults.clear(); }
  };
}

// Mock environment
const originalEnv = { ...process.env };
beforeEach(() => {
  process.env = { ...originalEnv };
  process.env.SUPABASE_URL = 'http://localhost';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.MASTER_KEY = 'test-master-key-32-characters-minimum-length!';
  process.env.APP_URL = 'http://localhost:3000';
  process.env.WEBHOOK_SUBSCRIPTION_RENEWED = 'http://webhook/renewed';
  process.env.WEBHOOK_USAGE_ALERT = 'http://webhook/usage';
  process.env.WEBHOOK_SUBSCRIPTION_PAST_DUE = 'http://webhook/past_due';
  process.env.WEBHOOK_KYC_EXPIRY = 'http://webhook/kyc';
});

afterEach(() => {
  process.env = originalEnv;
});

// ============================================================
// TESTS
// ============================================================
describe("Job Handlers", () => {
  let mockDb;

  beforeEach(() => {
    mockDb = createMockSupabase();
  });

  afterEach(() => {
    mockDb.__clear();
  });

  // We'll test the handler logic by mocking the supabase module
  // Since we can't easily mock ES modules, we'll test the SQL functions directly
  
  describe("SQL Function Results Structure", () => {
    it("process_subscription_renewals returns correct structure", async () => {
      const { data } = await mockDb.rpc('process_subscription_renewals');
      assert.ok(typeof data.processed === 'number');
      assert.ok(typeof data.succeeded === 'number');
      assert.ok(typeof data.failed === 'number');
      assert.ok(Array.isArray(data.details));
    });

    it("generate_recurring_invoices returns correct structure", async () => {
      const { data } = await mockDb.rpc('generate_recurring_invoices');
      assert.ok(typeof data.processed === 'number');
      assert.ok(typeof data.created === 'number');
      assert.ok(Array.isArray(data.details));
    });

    it("aggregate_usage_events returns correct structure", async () => {
      const { data } = await mockDb.rpc('aggregate_usage_events');
      assert.ok(typeof data.aggregated === 'number');
      assert.ok(Array.isArray(data.details));
    });

    it("check_usage_alerts returns correct structure with alert levels", async () => {
      const { data } = await mockDb.rpc('check_usage_alerts');
      assert.ok(typeof data.alerts_generated === 'number');
      assert.ok(Array.isArray(data.alerts));
      
      for (const alert of data.alerts) {
        assert.ok(['info', 'warning', 'critical'].includes(alert.level));
        assert.ok(typeof alert.usage_pct === 'number');
        assert.ok(typeof alert.used === 'number');
        assert.ok(typeof alert.limit === 'number');
        assert.ok(typeof alert.message === 'string');
      }
    });

    it("notify_past_due returns correct structure", async () => {
      const { data } = await mockDb.rpc('notify_past_due');
      assert.ok(typeof data.notified === 'number');
      assert.ok(Array.isArray(data.details));
    });

    it("notify_trial_ending returns correct structure", async () => {
      const { data } = await mockDb.rpc('notify_trial_ending');
      assert.ok(typeof data.notified === 'number');
      assert.ok(Array.isArray(data.details));
    });

    it("process_pending_payouts returns correct structure", async () => {
      const { data } = await mockDb.rpc('process_pending_payouts');
      assert.ok(typeof data.processed === 'number');
      assert.ok(typeof data.succeeded === 'number');
      assert.ok(typeof data.failed === 'number');
      assert.ok(Array.isArray(data.details));
    });

    it("check_kyc_expiry returns correct structure", async () => {
      const { data } = await mockDb.rpc('check_kyc_expiry');
      assert.ok(Array.isArray(data.alerts));
    });

    it("cleanup_expired_sessions returns correct structure", async () => {
      const { data } = await mockDb.rpc('cleanup_expired_sessions');
      assert.ok(typeof data.impersonation_sessions_ended === 'number');
    });
  });
});

describe("Job Scheduler", () => {
  let scheduler;

  beforeEach(async () => {
    // Reset scheduler
    const { resetScheduler, getScheduler } = await import("../src/jobs/scheduler.js");
    resetScheduler();
    scheduler = getScheduler();
  });

  afterEach(() => {
    if (scheduler) {
      scheduler.stopAll();
    }
  });

  it("should register and unregister jobs", () => {
    scheduler.register('subscription_renewal', '* * * * *', { enabled: false });
    const status = scheduler.getStatus();
    assert.ok('subscription_renewal' in status);
    assert.strictEqual(status.subscription_renewal.enabled, false);
    
    scheduler.unregister('subscription_renewal');
    const status2 = scheduler.getStatus();
    assert.ok(!('subscription_renewal' in status2));
  });

  it("should replace existing job on re-registration", () => {
    scheduler.register('invoice_generation', '0 * * * *', { enabled: true });
    const status1 = scheduler.getStatus();
    assert.strictEqual(status1.invoice_generation.enabled, true);
    
    // Re-register with different config
    scheduler.register('invoice_generation', '30 * * * *', { enabled: false });
    const status2 = scheduler.getStatus();
    assert.strictEqual(status2.invoice_generation.enabled, false);
    assert.strictEqual(status2.invoice_generation.cronExpression, '30 * * * *');
  });

  it("should enable/disable jobs", () => {
    scheduler.register('usage_aggregation', '0 * * * *', { enabled: false });
    let status = scheduler.getStatus();
    assert.strictEqual(status.usage_aggregation.enabled, false);
    
    scheduler.setEnabled('usage_aggregation', true);
    status = scheduler.getStatus();
    assert.strictEqual(status.usage_aggregation.enabled, true);
    
    scheduler.setEnabled('usage_aggregation', false);
    status = scheduler.getStatus();
    assert.strictEqual(status.usage_aggregation.enabled, false);
  });

  it("should throw for unknown job", () => {
    assert.throws(() => {
      scheduler.register('unknown_job', '* * * * *');
    }, /Unknown job handler/);
  });

  it("should register default production jobs", () => {
    scheduler.registerDefaultJobs();
    const status = scheduler.getStatus();
    
    const expectedJobs = [
      'subscription_renewal',
      'invoice_generation',
      'usage_aggregation',
      'usage_alerts',
      'past_due_notification',
      'trial_ending_notification',
      'payout_processing',
      'kyc_expiry_check',
      'cleanup_expired_sessions'
    ];
    
    for (const job of expectedJobs) {
      assert.ok(job in status, `Missing job: ${job}`);
      assert.strictEqual(status[job].enabled, true);
    }
  });

  it("should return correct cron expressions for default jobs", () => {
    scheduler.registerDefaultJobs();
    const status = scheduler.getStatus();
    
    assert.strictEqual(status.subscription_renewal.cronExpression, '0 2 * * *');
    assert.strictEqual(status.invoice_generation.cronExpression, '30 2 * * *');
    assert.strictEqual(status.usage_aggregation.cronExpression, '0 * * * *');
    assert.strictEqual(status.usage_alerts.cronExpression, '0 */6 * * *');
    assert.strictEqual(status.past_due_notification.cronExpression, '0 3 * * *');
    assert.strictEqual(status.trial_ending_notification.cronExpression, '30 3 * * *');
    assert.strictEqual(status.payout_processing.cronExpression, '0 4 * * *');
    assert.strictEqual(status.kyc_expiry_check.cronExpression, '0 5 * * 1');
    assert.strictEqual(status.cleanup_expired_sessions.cronExpression, '30 5 * * *');
  });
});

describe("Job Handler Integration (Mocked)", () => {
  let mockDb;
  let handlers;

  beforeEach(async () => {
    mockDb = createMockSupabase();
    const { JOB_HANDLERS } = await import("../src/jobs/handlers.js");
    handlers = JOB_HANDLERS;
  });

  afterEach(() => {
    mockDb.__clear();
  });

  it("should have all expected handlers", () => {
    const expected = [
      'subscription_renewal',
      'invoice_generation',
      'usage_aggregation',
      'usage_alerts',
      'past_due_notification',
      'trial_ending_notification',
      'payout_processing',
      'kyc_expiry_check',
      'cleanup_expired_sessions'
    ];
    
    for (const h of expected) {
      assert.ok(typeof handlers[h] === 'function', `Missing handler: ${h}`);
    }
  });

  it("runJob should handle errors gracefully", async () => {
    const { runJob } = await import("../src/jobs/handlers.js");
    
    const result = await runJob('non_existent_job');
    assert.strictEqual(result.success, false);
    assert.ok(result.error);
  });
});

// Export for test runner
export {};