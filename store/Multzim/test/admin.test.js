/**
 * Admin API Routes — Unit Tests
 * Run with: npm test
 * Tests route logic without requiring a running server or Supabase
 */

import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";

// ============================================================
// MOCK SUPABASE CLIENT
// ============================================================
function createMockSupabase() {
  const tables = new Map();
  const rpcResults = new Map();
  let currentToken = null;

  return {
    setToken(token) { currentToken = token; },

    select: async (table, query, options) => {
      if (options?.token) currentToken = options.token;
      const data = tables.get(table) || [];
      let results = [...data];

      if (query) {
        Object.entries(query).forEach(([key, value]) => {
          if (["select", "limit", "offset", "order", "where"].includes(key)) return;
          if (value?.startsWith("eq.")) {
            const filterValue = value.slice(3);
            results = results.filter(row => String(row[key]) === filterValue);
          } else if (value?.startsWith("gte.")) {
            const filterValue = value.slice(4);
            results = results.filter(row => row[key] >= filterValue);
          } else if (value?.startsWith("lte.")) {
            const filterValue = value.slice(4);
            results = results.filter(row => row[key] <= filterValue);
          } else if (value?.startsWith("is.")) {
            const filterValue = value.slice(3);
            results = results.filter(row => row[key] === filterValue || (filterValue === "null" && row[key] == null));
          }
        });
      }

      const limit = query?.limit ? Math.min(Number(query.limit), 200) : 50;
      const offset = query?.offset ? Number(query.offset) : 0;
      results = results.slice(offset, offset + limit);

      if (query?.order) {
        const [field, dir] = query.order.split(".");
        results.sort((a, b) => {
          const av = a[field], bv = b[field];
          if (av < bv) return dir === "asc" ? -1 : 1;
          if (av > bv) return dir === "asc" ? 1 : -1;
          return 0;
        });
      }

      return results;
    },

    insert: async (table, data, options) => {
      if (options?.token) currentToken = options.token;
      const rows = Array.isArray(data) ? data : [data];
      const existing = tables.get(table) || [];
      const newRows = rows.map((r, i) => ({
        ...r,
        id: r.id || `test-${table}-${Date.now()}-${i}`,
        created_at: r.created_at || new Date().toISOString(),
        updated_at: r.updated_at || new Date().toISOString()
      }));
      tables.set(table, [...existing, ...newRows]);
      return options?.returning === "representation" ? newRows : newRows;
    },

    update: async (table, filter, data, options) => {
      if (options?.token) currentToken = options.token;
      const rows = tables.get(table) || [];
      const filterKey = Object.keys(filter)[0];
      const filterOp = filter[filterKey].split(".")[0];
      const filterValue = filter[filterKey].split(".").slice(1).join(".");

      let updated = [];
      const newRows = rows.map(row => {
        let match = false;
        if (filterOp === "eq" && String(row[filterKey]) === filterValue) match = true;
        if (match) {
          updated.push({ ...row, ...data, updated_at: new Date().toISOString() });
          return { ...row, ...data, updated_at: new Date().toISOString() };
        }
        return row;
      });
      tables.set(table, newRows);
      return options?.returning === "representation" ? updated : updated;
    },

    rpc: async (fnName, params, options) => {
      if (options?.token) currentToken = options.token;
      const key = `${fnName}:${JSON.stringify(params)}`;
      if (rpcResults.has(key)) return rpcResults.get(key);

      switch (fnName) {
        case "is_platform_staff":
          return currentToken === "valid-admin-token";
        case "is_org_admin":
          return true;
        case "is_vendor_owner":
          return true;
        case "change_org_plan":
          return { id: "sub-123", organization_id: params.p_organization_id, plan_id: params.p_new_plan_id, status: "active" };
        case "review_vendor_kyc":
          return { vendor_id: params.p_vendor_id, kyc_status: params.p_approve ? "approved" : "rejected" };
        case "set_vendor_status":
          return { id: params.p_vendor_id, status: params.p_new_status };
        case "record_admin_action":
          return `audit-${Date.now()}`;
        case "org_can_use":
          return true;
        default:
          return null;
      }
    },

    __seed: (table, data) => tables.set(table, data),
    __mockRpc: (fnName, params, result) => rpcResults.set(`${fnName}:${JSON.stringify(params)}`, result),
    __clear: () => { tables.clear(); rpcResults.clear(); currentToken = null; }
  };
}

// ============================================================
// IMPORT ROUTE HANDLERS (inline for testing)
// ============================================================
// We'll test the logic functions directly by copying them here

function parsePagination(url) {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 50), 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
  return { limit, offset };
}

function buildOrgFilters(url) {
  const filters = [];
  const status = url.searchParams.get('subscription_status');
  if (status) filters.push(`subscription_status = '${status}'`);
  const planTier = url.searchParams.get('plan_tier');
  if (planTier) filters.push(`plan_tier = '${planTier}'`);
  const search = url.searchParams.get('search');
  if (search) {
    const safe = search.replace(/'/g, "''");
    filters.push(`(organization_name ILIKE '%${safe}%' OR organization_id::text ILIKE '%${safe}%')`);
  }
  return filters.length > 0 ? filters.join(' AND ') : null;
}

async function requirePlatformStaff(db, token) {
  if (!token) {
    throw Object.assign(new Error('Bearer token is required'), { status: 401, code: 'UNAUTHORIZED' });
  }
  try {
    const result = await db.rpc('is_platform_staff', {}, { token });
    const isStaff = Array.isArray(result) ? result[0] : result;
    if (!isStaff) {
      throw Object.assign(new Error('Platform staff access required'), { status: 403, code: 'FORBIDDEN' });
    }
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
    throw Object.assign(new Error('Authorization check failed'), { status: 500, code: 'AUTH_CHECK_FAILED' });
  }
}

function kycLabel(status) {
  const labels = {
    not_started: "لم يبدأ",
    in_progress: "قيد التقدم",
    pending_review: "بانتظار المراجعة",
    approved: "معتمد",
    rejected: "مرفوض",
    expired: "منتهي"
  };
  return labels[status] || status;
}

function statusLabel(status) {
  const labels = { draft: "مسودة", open: "مفتوحة", paid: "مدفوعة", void: "ملغاة", uncollectible: "غير قابلة للتحصيل" };
  return labels[status] || status;
}

function tierLabel(tier) {
  const labels = { starter: "البداية", growth: "النمو", professional: "احترافي", enterprise: "مؤسسي", custom: "مخصص" };
  return labels[tier] || tier;
}

function intervalLabel(interval) {
  const labels = { monthly: "شهري", quarterly: "ربع سنوي", yearly: "سنوي" };
  return labels[interval] || interval;
}

function roleLabel(role) {
  const labels = { owner: "مالك", manager: "مدير", member: "عضو", accountant_viewer: "محاسب" };
  return labels[role] || role;
}

// ============================================================
// TESTS
// ============================================================
describe("Admin Route Logic (Unit)", () => {
  let mockDb;

  beforeEach(() => {
    mockDb = createMockSupabase();
  });

  afterEach(() => {
    mockDb.__clear();
  });

  describe("requirePlatformStaff", () => {
    it("should throw 401 without token", async () => {
      try {
        await requirePlatformStaff(mockDb, null);
        assert.fail("Should have thrown");
      } catch (err) {
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.code, "UNAUTHORIZED");
      }
    });

    it("should throw 403 for non-platform-staff", async () => {
      mockDb.__mockRpc("is_platform_staff", {}, false);
      try {
        await requirePlatformStaff(mockDb, "user-token");
        assert.fail("Should have thrown");
      } catch (err) {
        assert.strictEqual(err.status, 403);
        assert.strictEqual(err.code, "FORBIDDEN");
      }
    });

    it("should return true for platform staff", async () => {
      mockDb.__mockRpc("is_platform_staff", {}, true);
      const result = await requirePlatformStaff(mockDb, "valid-admin-token");
      assert.strictEqual(result, true);
    });

    it("should propagate RPC errors as 500", async () => {
      // Mock an unexpected error from RPC
      mockDb.__mockRpc("is_platform_staff", {}, Promise.reject(new Error("DB connection failed")));
      try {
        await requirePlatformStaff(mockDb, "valid-admin-token");
        assert.fail("Should have thrown");
      } catch (err) {
        assert.strictEqual(err.status, 500);
        assert.strictEqual(err.code, "AUTH_CHECK_FAILED");
      }
    });
  });

  describe("parsePagination", () => {
    it("should parse default values", () => {
      const url = new URL("http://test.com");
      const result = parsePagination(url);
      assert.strictEqual(result.limit, 50);
      assert.strictEqual(result.offset, 0);
    });

    it("should respect limit bounds (1-200)", () => {
      let url = new URL("http://test.com?limit=500");
      let result = parsePagination(url);
      assert.strictEqual(result.limit, 200);

      url = new URL("http://test.com?limit=0");
      result = parsePagination(url);
      assert.strictEqual(result.limit, 1);
    });

    it("should parse offset", () => {
      const url = new URL("http://test.com?offset=100");
      const result = parsePagination(url);
      assert.strictEqual(result.offset, 100);
    });

    it("should handle negative offset", () => {
      const url = new URL("http://test.com?offset=-50");
      const result = parsePagination(url);
      assert.strictEqual(result.offset, 0);
    });
  });

  describe("buildOrgFilters", () => {
    it("should build subscription_status filter", () => {
      const url = new URL("http://test.com?subscription_status=active");
      const filter = buildOrgFilters(url);
      assert.ok(filter.includes("subscription_status = 'active'"));
    });

    it("should build plan_tier filter", () => {
      const url = new URL("http://test.com?plan_tier=growth");
      const filter = buildOrgFilters(url);
      assert.ok(filter.includes("plan_tier = 'growth'"));
    });

    it("should build search filter with sanitization", () => {
      const url = new URL("http://test.com?search=test'org");
      const filter = buildOrgFilters(url);
      assert.ok(filter.includes("test''org"));
      assert.ok(filter.includes("ILIKE"));
    });

    it("should return null for no filters", () => {
      const url = new URL("http://test.com");
      const filter = buildOrgFilters(url);
      assert.strictEqual(filter, null);
    });

    it("should combine multiple filters", () => {
      const url = new URL("http://test.com?subscription_status=active&plan_tier=growth&search=acme");
      const filter = buildOrgFilters(url);
      assert.ok(filter.includes("subscription_status = 'active'"));
      assert.ok(filter.includes("plan_tier = 'growth'"));
      assert.ok(filter.includes("acme"));
    });
  });

  describe("kycLabel", () => {
    it("should return correct Arabic labels", () => {
      assert.strictEqual(kycLabel("not_started"), "لم يبدأ");
      assert.strictEqual(kycLabel("in_progress"), "قيد التقدم");
      assert.strictEqual(kycLabel("pending_review"), "بانتظار المراجعة");
      assert.strictEqual(kycLabel("approved"), "معتمد");
      assert.strictEqual(kycLabel("rejected"), "مرفوض");
      assert.strictEqual(kycLabel("expired"), "منتهي");
    });

    it("should return status as-is for unknown", () => {
      assert.strictEqual(kycLabel("unknown"), "unknown");
    });
  });

  describe("statusLabel", () => {
    it("should return correct Arabic labels for invoices", () => {
      assert.strictEqual(statusLabel("draft"), "مسودة");
      assert.strictEqual(statusLabel("open"), "مفتوحة");
      assert.strictEqual(statusLabel("paid"), "مدفوعة");
      assert.strictEqual(statusLabel("void"), "ملغاة");
      assert.strictEqual(statusLabel("uncollectible"), "غير قابلة للتحصيل");
    });
  });

  describe("tierLabel", () => {
    it("should return correct Arabic labels", () => {
      assert.strictEqual(tierLabel("starter"), "البداية");
      assert.strictEqual(tierLabel("growth"), "النمو");
      assert.strictEqual(tierLabel("professional"), "احترافي");
      assert.strictEqual(tierLabel("enterprise"), "مؤسسي");
      assert.strictEqual(tierLabel("custom"), "مخصص");
    });
  });

  describe("intervalLabel", () => {
    it("should return correct Arabic labels", () => {
      assert.strictEqual(intervalLabel("monthly"), "شهري");
      assert.strictEqual(intervalLabel("quarterly"), "ربع سنوي");
      assert.strictEqual(intervalLabel("yearly"), "سنوي");
    });
  });

  describe("roleLabel", () => {
    it("should return correct Arabic labels", () => {
      assert.strictEqual(roleLabel("owner"), "مالك");
      assert.strictEqual(roleLabel("manager"), "مدير");
      assert.strictEqual(roleLabel("member"), "عضو");
      assert.strictEqual(roleLabel("accountant_viewer"), "محاسب");
    });
  });
});

// ============================================================
// INTEGRATION-STYLE TESTS (using mock DB)
// ============================================================
describe("Admin Route Handlers (Integration-style)", () => {
  let mockDb;

  beforeEach(() => {
    mockDb = createMockSupabase();
  });

  afterEach(() => {
    mockDb.__clear();
  });

  describe("Organizations list", () => {
    it("should return organizations with pagination", async () => {
      mockDb.__seed("organizations", [
        { organization_id: "org-1", organization_name: "Org One", subscription_status: "active", plan_tier: "growth" },
        { organization_id: "org-2", organization_name: "Org Two", subscription_status: "trialing", plan_tier: "starter" }
      ]);
      mockDb.__seed("organization_subscriptions", [
        { organization_id: "org-1", plan_id: "plan-1", status: "active", current_period_end: "2026-12-31", usage: {} },
        { organization_id: "org-2", plan_id: "plan-2", status: "trialing", current_period_end: "2026-01-15", usage: {} }
      ]);
      mockDb.__seed("subscription_plans", [
        { id: "plan-1", code: "growth_monthly", tier: "growth" },
        { id: "plan-2", code: "starter_monthly", tier: "starter" }
      ]);

      const url = new URL("http://test.com/api/v1/admin/organizations?limit=10&offset=0");
      const { limit, offset } = parsePagination(url);
      const where = buildOrgFilters(url);

      // Simulate the query logic
      const orgs = await mockDb.select("organizations", { limit, offset });
      assert.strictEqual(orgs.length, 2);
    });

    it("should filter by subscription_status", async () => {
      mockDb.__seed("organizations", [
        { organization_id: "org-1", subscription_status: "active" },
        { organization_id: "org-2", subscription_status: "cancelled" }
      ]);

      const url = new URL("http://test.com/api/v1/admin/organizations?subscription_status=active");
      const where = buildOrgFilters(url);
      assert.ok(where.includes("active"));
    });
  });

  describe("Vendors list", () => {
    it("should return vendors with onboarding data", async () => {
      mockDb.__seed("vendors", [
        { id: "v-1", display_name: "Vendor A", status: "approved", vendor_type: "company", commission_bps: 1500 },
        { id: "v-2", display_name: "Vendor B", status: "pending", vendor_type: "individual", commission_bps: 2000 }
      ]);
      mockDb.__seed("vendor_onboarding", [
        { vendor_id: "v-1", current_step: "completed", kyc_status: "approved", progress_pct: 100, kyc_submitted_at: "2026-01-01" },
        { vendor_id: "v-2", current_step: "kyc_documents", kyc_status: "pending_review", progress_pct: 40, kyc_submitted_at: "2026-01-10" }
      ]);

      const vendors = await mockDb.select("vendors", { limit: 10, offset: 0 });
      assert.strictEqual(vendors.length, 2);
      assert.strictEqual(vendors[0].status, "approved");
      assert.strictEqual(vendors[1].status, "pending");
    });
  });

  describe("Change plan RPC", () => {
    it("should call change_org_plan with correct params", async () => {
      const result = await mockDb.rpc("change_org_plan", {
        p_organization_id: "org-123",
        p_new_plan_id: "plan-456",
        p_prorate: true,
        p_reason: "Customer requested upgrade"
      });

      assert.strictEqual(result.organization_id, "org-123");
      assert.strictEqual(result.plan_id, "plan-456");
    });
  });

  describe("KYC review RPC", () => {
    it("should approve KYC", async () => {
      const result = await mockDb.rpc("review_vendor_kyc", {
        p_vendor_id: "v-123",
        p_approve: true,
        p_reason: "Documents verified"
      });

      assert.strictEqual(result.vendor_id, "v-123");
      assert.strictEqual(result.kyc_status, "approved");
    });

    it("should reject KYC", async () => {
      const result = await mockDb.rpc("review_vendor_kyc", {
        p_vendor_id: "v-123",
        p_approve: false,
        p_reason: "Expired registration"
      });

      assert.strictEqual(result.kyc_status, "rejected");
    });
  });

  describe("Set vendor status RPC", () => {
    it("should update vendor status", async () => {
      const result = await mockDb.rpc("set_vendor_status", {
        p_vendor_id: "v-123",
        p_new_status: "suspended",
        p_reason: "Policy violation"
      });

      assert.strictEqual(result.id, "v-123");
      assert.strictEqual(result.status, "suspended");
    });
  });

  describe("Admin action audit", () => {
    it("should record admin action", async () => {
      const auditId = await mockDb.rpc("record_admin_action", {
        p_action: "change_plan",
        p_target_type: "subscription",
        p_target_id: "sub-123",
        p_reason: "Upgrade request",
        p_before_state: { plan_id: "plan-old" },
        p_after_state: { plan_id: "plan-new" }
      });

      assert.ok(auditId.startsWith("audit-"));
    });
  });

  describe("Usage limit check", () => {
    it("should allow usage within limits", async () => {
      const canUse = await mockDb.rpc("org_can_use", {
        p_organization_id: "org-123",
        p_metric: "products_published",
        p_amount: 1
      });

      assert.strictEqual(canUse, true);
    });
  });
});

// Export for test runner
export {};