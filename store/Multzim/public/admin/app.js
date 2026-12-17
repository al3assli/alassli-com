/* alassli Admin Dashboard — Multi-tenancy Management */
(function () {
  "use strict";

  // ============================================================
  // UTILITIES
  // ============================================================
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const fmt = (n) => new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 0 }).format(n);
  const fmtCurrency = (minor) => `${fmt(minor / 100)} ر.س`;
  const safe = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (v) => (v === null || v === undefined) ? "—" : `${v >= 0 ? "+" : ""}${v}%`;

  const toastEl = $("#toast");
  let toastTimer;
  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  // API Base
  const API_BASE = "https://api.alassli.com/api/v1";
  const AUTH_TOKEN = localStorage.getItem("access_token") || localStorage.getItem("admin_token") || "";
  const USER_ROLE = localStorage.getItem("user_role") || "";

  // فحص المصادقة والصلاحية قبل تحميل لوحة الإدارة
  async function checkAuth() {
    if (!AUTH_TOKEN) {
      window.location.href = "/login.html";
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        headers: { "Authorization": `Bearer ${AUTH_TOKEN}` }
      });
      if (!res.ok) {
        localStorage.removeItem("access_token");
        window.location.href = "/login.html";
        return;
      }
      const user = await res.json();
      // فقط الإدارة والموظفون يمكنهم دخول لوحة الإدارة
      if (!["admin", "platform_staff"].includes(user.role)) {
        window.location.href = "/store.html";
        return;
      }
      // إخفاء أقسام خاصة بالإدارة العليا فقط عن الموظفين العاديين
      if (user.role !== "admin") {
        document.querySelectorAll("[data-role=admin-only]").forEach(el => el.style.display = "none");
      }
    } catch {
      window.location.href = "/login.html";
    }
  }

  checkAuth();

  async function api(path, options = {}) {
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      ...(AUTH_TOKEN ? { "Authorization": `Bearer ${AUTH_TOKEN}` } : {}),
      ...options.headers
    };
    const res = await fetch(`${API_BASE}${path}`, { ...options, headers, credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.error;
      err.details = data.details;
      throw err;
    }
    return data;
  }

  // ============================================================
  // SIDEBAR NAVIGATION
  // ============================================================
  const sections = $$(".page-section");
  const navItems = $$(".nav-item");

  function showSection(sectionName) {
    sections.forEach(s => s.classList.toggle("active", s.id === `section-${sectionName}`));
    navItems.forEach(item => item.classList.toggle("active", item.dataset.section === sectionName));
    const crumb = $("#crumbCurrent");
    if (crumb) crumb.textContent = sectionName;
    closeSidebar();

    // Load section data
    loadSectionData(sectionName);
  }

  navItems.forEach(btn => {
    btn.addEventListener("click", () => showSection(btn.dataset.section));
  });

  // Mobile sidebar
  const sidebar = $("#sidebar");
  const overlay = $("#sidebarOverlay");
  function openSidebar() { sidebar?.classList.add("open"); overlay?.classList.add("show"); }
  function closeSidebar() { sidebar?.classList.remove("open"); overlay?.classList.remove("show"); }
  $("#mobileMenu")?.addEventListener("click", openSidebar);
  overlay?.addEventListener("click", closeSidebar);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSidebar(); });

  // ============================================================
  // MODAL HANDLERS
  // ============================================================
  const modals = $$("dialog.modal");
  function openModal(id) { const m = $(`#${id}`); if (m) m.showModal(); }
  function closeModal(id) { const m = $(`#${id}`); if (m) m.close(); }

  // Close on backdrop click
  modals.forEach(modal => {
    modal.addEventListener("click", (e) => {
      const rect = modal.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        modal.close();
      }
    });
  });

  // Form submissions
  const forms = {
    kycReviewForm: handleKycReview,
    vendorStatusForm: handleVendorStatusChange,
    changePlanForm: handleChangePlan,
    cancelSubForm: handleCancelSubscription,
    markInvoicePaidForm: handleMarkInvoicePaid,
    startImpersonationForm: handleStartImpersonation,
    planForm: handlePlanSave,
  };

  Object.entries(forms).forEach(([formId, handler]) => {
    const form = $(`#${formId}`);
    if (form) form.addEventListener("submit", handler);
  });

  // Cancel buttons
  $$(".modal [value='cancel']").forEach(btn => {
    btn.addEventListener("click", () => btn.closest("dialog").close());
  });

  // ============================================================
  // SECTION DATA LOADING
  // ============================================================
  let currentPagination = { organizations: { offset: 0 }, vendors: { offset: 0 }, invoices: { offset: 0 }, audit: { offset: 0 } };

  async function loadSectionData(section) {
    try {
      switch (section) {
        case "overview": await loadOverview(); break;
        case "metrics": await loadDetailedMetrics(); break;
        case "organizations": await loadOrganizations(); break;
        case "vendors": await loadVendors(); break;
        case "invoices": await loadInvoices(); break;
        case "reports-mrr": await loadMrrReport(); break;
        case "reports-org-health": await loadOrgHealthReport(); break;
        case "reports-vendor-onboarding": await loadOnboardingReport(); break;
        case "audit-log": await loadAuditLog(); break;
        case "impersonation": await loadImpersonation(); break;
        case "plans": await loadPlans(); break;
      }
    } catch (err) {
      console.error("Failed to load section:", section, err);
      showToast(`فشل تحميل البيانات: ${err.message}`);
    }
  }

  // ============================================================
  // OVERVIEW
  // ============================================================
  async function loadOverview() {
    const [metricsRes, orgsRes] = await Promise.allSettled([
      api("/admin/reports/platform-metrics"),
      api("/admin/organizations?limit=5")
    ]);

    // Metrics cards
    const metricsContainer = $("#overviewMetrics");
    if (metricsRes.status === "fulfilled") {
      const m = metricsRes.value.data || {};
      metricsContainer.innerHTML = `
        <article class="metric-card" data-metric="orgs">
          <div class="metric-label">مؤسسات نشطة</div>
          <div class="metric-value">${fmt(m.active_organizations || 0)}</div>
        </article>
        <article class="metric-card" data-metric="subs">
          <div class="metric-label">اشتراكات نشطة</div>
          <div class="metric-value">${fmt(m.active_subscriptions || 0)}</div>
        </article>
        <article class="metric-card" data-metric="trial">
          <div class="metric-label">اشتراكات تجريبية</div>
          <div class="metric-value">${fmt(m.trialing_subscriptions || 0)}</div>
        </article>
        <article class="metric-card" data-metric="past_due">
          <div class="metric-label">متأخر الدفع</div>
          <div class="metric-value metric-change down">${fmt(m.past_due_subscriptions || 0)}</div>
        </article>
        <article class="metric-card" data-metric="vendors">
          <div class="metric-label">بائعين معتمدين</div>
          <div class="metric-value">${fmt(m.approved_vendors || 0)}</div>
        </article>
        <article class="metric-card" data-metric="pending_vendors">
          <div class="metric-label">بائعين قيد المراجعة</div>
          <div class="metric-value metric-change down">${fmt(m.pending_vendors || 0)}</div>
        </article>
        <article class="metric-card" data-metric="revenue">
          <div class="metric-label">إيرادات 30 يوم</div>
          <div class="metric-value">${fmtCurrency(m.revenue_minor_30d || 0)}</div>
        </article>
        <article class="metric-card" data-metric="commission">
          <div class="metric-label">عمولة المنصة 30 يوم</div>
          <div class="metric-value">${fmtCurrency(m.platform_commission_minor_30d || 0)}</div>
        </article>
        <article class="metric-card" data-metric="tickets">
          <div class="metric-label">تذاكر مفتوحة</div>
          <div class="metric-value metric-change down">${fmt(m.open_support_tickets || 0)}</div>
        </article>
        <article class="metric-card" data-metric="disputes">
          <div class="metric-label">نزاعات مفتوحة</div>
          <div class="metric-value metric-change down">${fmt(m.open_disputes || 0)}</div>
        </article>
        <article class="metric-card" data-metric="refunds">
          <div class="metric-label">ردود أموال معلقة</div>
          <div class="metric-value metric-change down">${fmt(m.pending_refunds || 0)}</div>
        </article>
      `;
    }

    // Recent organizations table
    const tableContainer = $("#recentOrgsTable");
    if (orgsRes.status === "fulfilled") {
      const orgs = orgsRes.value.data || [];
      tableContainer.innerHTML = renderOrgsTable(orgs, true);
    }

    // TODO: Load charts (revenue, plan distribution)
    $("#revChart").innerHTML = '<div class="loading">يتطلب مكتبة رسوم بيانية</div>';
    $("#planChart").innerHTML = '<div class="loading">يتطلب مكتبة رسوم بيانية</div>';
  }

  // ============================================================
  // ORGANIZATIONS
  // ============================================================
  async function loadOrganizations(reset = false) {
    if (reset) currentPagination.organizations.offset = 0;
    const { offset } = currentPagination.organizations;
    const limit = 20;
    const status = $("#orgStatusFilter")?.value || "";
    const plan = $("#orgPlanFilter")?.value || "";
    const search = $("#globalSearch")?.value || "";

    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) params.set("subscription_status", status);
    if (plan) params.set("plan_tier", plan);
    if (search) params.set("search", search);

    const res = await api(`/admin/organizations?${params}`);
    const orgs = res.data || [];
    const meta = res.meta || {};

    const tableContainer = $("#orgsTable");
    tableContainer.innerHTML = renderOrgsTable(orgs);

    renderPagination("orgsPagination", meta, (page) => {
      currentPagination.organizations.offset = (page - 1) * limit;
      loadOrganizations();
    });

    // Update badge
    $("#orgBadge").textContent = meta.total_count || orgs.length;
    $("#orgBadge").hidden = !meta.total_count;
  }

  function renderOrgsTable(orgs, minimal = false) {
    if (!orgs.length) return '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg><p>لا توجد مؤسسات</p></div>';

    const rows = orgs.map(org => {
      const usagePct = org.products_limit ? Math.round((org.products_used / org.products_limit) * 100) : 0;
      return `
        <tr data-org-id="${org.organization_id}" style="cursor: pointer;">
          <td><strong>${safe(org.organization_name)}</strong></td>
          <td><span class="badge badge-${org.subscription_status}">${safe(org.subscription_status)}</span></td>
          <td>${safe(org.plan_tier)} (${safe(org.plan_code)})</td>
          <td>${org.products_used}/${org.products_limit || "∞"} منتج</td>
          <td>${org.active_members} أعضاء</td>
          <td>${org.approved_vendors} بائعين</td>
          <td>${org.open_invoices > 0 ? `<span class="badge badge-open">${org.open_invoices} فواتير</span>` : "—"}</td>
          <td>${fmtCurrency(org.total_due_minor || 0)}</td>
          <td>${org.current_period_end ? new Date(org.current_period_end).toLocaleDateString("ar-SA") : "—"}</td>
          <td>
            <div class="table-actions">
              <button class="btn-icon" data-action="view-org" data-org-id="${org.organization_id}" title="عرض التفاصيل"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>
              <button class="btn-icon" data-action="change-plan" data-org-id="${org.organization_id}" title="تغيير الخطة"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg></button>
              <button class="btn-icon danger" data-action="cancel-sub" data-org-id="${org.organization_id}" title="إلغاء الاشتراك"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg></button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    return `
      <table>
        <thead>
          <tr>
            <th>المؤسسة</th>
            <th>الحالة</th>
            <th>الخطة</th>
            <th>استخدام المنتجات</th>
            <th>الأعضاء</th>
            <th>البائعون</th>
            <th>فواتير مفتوحة</th>
            <th>مستحق</th>
            <th>نهاية الدورة</th>
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // Organization detail modal
  $(document).on("click", "[data-action='view-org']", async (e) => {
    const orgId = e.currentTarget.dataset.orgId;
    await openOrgDetail(orgId);
  });

  async function openOrgDetail(orgId) {
    const modal = $("#orgDetailModal");
    const body = $("#orgDetailBody");
    body.innerHTML = '<div class="loading">جاري التحميل...</div>';
    openModal("orgDetailModal");

    try {
      const res = await api(`/admin/organizations/${orgId}`);
      const d = res.data;
      body.innerHTML = renderOrgDetail(d);
    } catch (err) {
      body.innerHTML = `<div class="empty-state"><p>فشل التحميل: ${err.message}</p></div>`;
    }
  }

  function renderOrgDetail(d) {
    const org = d.organization;
    const sub = d.subscription;
    const invoices = d.invoices || [];
    const members = d.members || [];
    const vendors = d.vendors || [];

    return `
      <div class="detail-grid">
        <div class="detail-section">
          <h4>معلومات المؤسسة</h4>
          <dl>
            <dt>الاسم</dt><dd>${safe(org.organization_name)}</dd>
            <dt>الحالة</dt><dd><span class="badge badge-${org.organization_status}">${safe(org.organization_status)}</span></dd>
            <dt>المعرف</dt><dd><code>${safe(org.organization_id)}</code></dd>
          </dl>
        </div>
        <div class="detail-section">
          <h4>الاشتراك</h4>
          ${sub ? `
            <dl>
              <dt>الخطة</dt><dd>${safe(sub.plan_code)} (${safe(sub.plan_tier)})</dd>
              <dt>الحالة</dt><dd><span class="badge badge-${sub.status}">${safe(sub.status)}</span></dd>
              <dt>الدورة الحالية</dt><dd>${sub.current_period_start ? new Date(sub.current_period_start).toLocaleDateString("ar-SA") : "—"} → ${sub.current_period_end ? new Date(sub.current_period_end).toLocaleDateString("ar-SA") : "—"}</dd>
              <dt>التجربة تنتهي</dt><dd>${sub.trial_ends_at ? new Date(sub.trial_ends_at).toLocaleDateString("ar-SA") : "—"}</dd>
              <dt>الغاء في</dt><dd>${sub.cancelled_at ? new Date(sub.cancelled_at).toLocaleDateString("ar-SA") : "—"}</dd>
              <dt>التجديد التلقائي</dt><dd>${sub.auto_renew ? "نعم" : "لا"}</dd>
            </dl>
          ` : "<p>لا يوجد اشتراك</p>"}
        </div>
        <div class="detail-section">
          <h4>الاستخدام</h4>
          <dl>
            <dt>منتجات</dt><dd>${org.products_used}/${org.products_limit || "∞"}</dd>
            <dt>تخزين</dt><dd>${org.storage_used_gb}/${org.storage_limit_gb || "∞"} GB</dd>
            <dt>مقاعد</dt><dd>${org.seats_used}/${org.seats_limit || "∞"}</dd>
          </dl>
        </div>
        <div class="detail-section">
          <h4>المالية</h4>
          <dl>
            <dt>فواتير مفتوحة</dt><dd>${org.open_invoices}</dd>
            <dt>إجمالي مستحق</dt><dd>${fmtCurrency(org.total_due_minor || 0)}</dd>
          </dl>
        </div>
      </div>

      <div class="detail-tabs">
        <div class="tab-buttons">
          <button class="tab-btn active" data-tab="invoices">الفواتير (${invoices.length})</button>
          <button class="tab-btn" data-tab="members">الأعضاء (${members.length})</button>
          <button class="tab-btn" data-tab="vendors">البائعون (${vendors.length})</button>
        </div>
        <div class="tab-panels">
          <div class="tab-panel active" id="tab-invoices">${renderInvoicesTable(invoices)}</div>
          <div class="tab-panel" id="tab-members">${renderMembersTable(members)}</div>
          <div class="tab-panel" id="tab-vendors">${renderVendorsTable(vendors, true)}</div>
        </div>
      </div>

      <div class="modal-footer" style="margin-top: 16px; border-top: 1px solid var(--admin-border);">
        <button class="btn btn-primary" data-action="change-plan" data-org-id="${org.organization_id}">تغيير الخطة</button>
        <button class="btn btn-danger" data-action="cancel-sub" data-org-id="${org.organization_id}">إلغاء الاشتراك</button>
      </div>
    `;
  }

  // Tab switching in modal
  $(document).on("click", ".tab-btn", (e) => {
    const tab = e.currentTarget.dataset.tab;
    $$(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    $$(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${tab}`));
  });

  // ============================================================
  // VENDORS
  // ============================================================
  async function loadVendors(reset = false) {
    if (reset) currentPagination.vendors.offset = 0;
    const { offset } = currentPagination.vendors;
    const limit = 20;
    const status = $("#vendorStatusFilter")?.value || "";
    const kyc = $("#vendorKycFilter")?.value || "";

    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) params.set("status", status);
    if (kyc) params.set("kyc_status", kyc);

    const res = await api(`/admin/vendors?${params}`);
    const vendors = res.data || [];
    const meta = res.meta || {};

    const tableContainer = $("#vendorsTable");
    tableContainer.innerHTML = renderVendorsTable(vendors);

    renderPagination("vendorsPagination", meta, (page) => {
      currentPagination.vendors.offset = (page - 1) * limit;
      loadVendors();
    });

    $("#vendorBadge").textContent = meta.total_count || vendors.length;
    $("#vendorBadge").hidden = !meta.total_count;
  }

  function renderVendorsTable(vendors, minimal = false) {
    if (!vendors.length) return '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg><p>لا يوجد بائعون</p></div>';

    const rows = vendors.map(v => {
      const ob = v.vendor_onboarding?.[0] || {};
      const kycStatus = ob.kyc_status || "not_started";
      const progress = ob.progress_pct || 0;
      return `
        <tr data-vendor-id="${v.id}" style="cursor: pointer;">
          <td><strong>${safe(v.display_name)}</strong><br><small>${safe(v.vendor_type)}</small></td>
          <td><span class="badge badge-${v.status}">${safe(v.status)}</span></td>
          <td><span class="badge badge-${kycStatus}">${kycLabel(kycStatus)}</span></td>
          <td>
            <div class="progress-bar" style="width: 120px;"><div style="width: ${progress}%"></div></div>
            <small>${progress}%</small>
          </td>
          <td>${v.stats?.products_published || 0}</td>
          <td>${v.stats?.services_published || 0}</td>
          <td>${fmtCurrency(v.commission_bps * 100 || 0)} / 10000</td>
          <td>${v.kyc_submitted_at ? new Date(v.kyc_submitted_at).toLocaleDateString("ar-SA") : "—"}</td>
          <td>
            <div class="table-actions">
              <button class="btn-icon" data-action="view-vendor" data-vendor-id="${v.id}" title="عرض التفاصيل"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>
              <button class="btn-icon" data-action="kyc-review" data-vendor-id="${v.id}" title="مراجعة KYC"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4"/><path d="M21 12c0 1-4 6-9 6s-9-5-9-6 4-6 9-6 9 5 9 6z"/></svg></button>
              <button class="btn-icon" data-action="vendor-status" data-vendor-id="${v.id}" title="تغيير الحالة"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    return `
      <table>
        <thead>
          <tr>
            <th>البائع</th>
            <th>الحالة</th>
            <th>KYC</th>
            <th>التقدم</th>
            <th>منتجات</th>
            <th>خدمات</th>
            <th>عمولة</th>
            <th>تقديم KYC</th>
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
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

  // Vendor detail modal
  $(document).on("click", "[data-action='view-vendor']", async (e) => {
    const vendorId = e.currentTarget.dataset.vendorId;
    await openVendorDetail(vendorId);
  });

  async function openVendorDetail(vendorId) {
    const modal = $("#vendorDetailModal");
    const body = $("#vendorDetailBody");
    body.innerHTML = '<div class="loading">جاري التحميل...</div>';
    openModal("vendorDetailModal");

    try {
      const res = await api(`/admin/vendors/${vendorId}`);
      const v = res.data;
      const ob = v.vendor_onboarding?.[0] || {};
      body.innerHTML = `
        <div class="detail-grid">
          <div class="detail-section">
            <h4>معلومات البائع</h4>
            <dl>
              <dt>الاسم</dt><dd>${safe(v.display_name)}</dd>
              <dt>النوع</dt><dd>${safe(v.vendor_type)}</dd>
              <dt>الحالة</dt><dd><span class="badge badge-${v.status}">${safe(v.status)}</span></dd>
              <dt>العمولة</dt><dd>${v.commission_bps} basis points (${(v.commission_bps / 100).toFixed(1)}%)</dd>
              <dt>التحقق</dt><dd>${safe(v.verification_status)}</dd>
              <dt>المعرف</dt><dd><code>${safe(v.id)}</code></dd>
            </dl>
          </div>
          <div class="detail-section">
            <h4>KYC & Onboarding</h4>
            <dl>
              <dt>الخطوة الحالية</dt><dd>${kycLabel(ob.current_step || "—")}</dd>
              <dt>حالة KYC</dt><dd><span class="badge badge-${ob.kyc_status}">${kycLabel(ob.kyc_status)}</span></dd>
              <dt>تقدم</dt><dd>${ob.progress_pct || 0}%</dd>
              <dt>تم التقديم</dt><dd>${ob.kyc_submitted_at ? new Date(ob.kyc_submitted_at).toLocaleDateString("ar-SA") : "—"}</dd>
              <dt>تمت المراجعة</dt><dd>${ob.kyc_reviewed_at ? new Date(ob.kyc_reviewed_at).toLocaleDateString("ar-SA") : "—"}</dd>
              <dt>الحساب البنكي</dt><dd>${ob.bank_account_verified ? "✅ موثق" : "❌ غير موثق"}</dd>
              <dt>اتفاقية العمولة</dt><dd>${ob.commission_agreed_at ? "✅ موقعة" : "❌ غير موقعة"}</dd>
            </dl>
          </div>
          <div class="detail-section">
            <h4>الإحصائيات</h4>
            <dl>
              <dt>منتجات منشورة</dt><dd>${v.stats?.products_published || 0}</dd>
              <dt>إجمالي المنتجات</dt><dd>${v.stats?.products_total || 0}</dd>
              <dt>خدمات منشورة</dt><dd>${v.stats?.services_published || 0}</dd>
              <dt>إجمالي الخدمات</dt><dd>${v.stats?.services_total || 0}</dd>
            </dl>
          </div>
          <div class="detail-section">
            <h4>المتجر</h4>
            <dl>
              ${v.vendor_stores?.[0] ? `
                <dt>اسم المتجر</dt><dd>${safe(v.vendor_stores[0].name)}</dd>
                <dt>الرابط</dt><dd>${safe(v.vendor_stores[0].slug)}</dd>
                <dt>حالة المتجر</dt><dd><span class="badge badge-${v.vendor_stores[0].status}">${safe(v.vendor_stores[0].status)}</span></dd>
              ` : "<dt>لا يوجد متجر</dt><dd>—</dd>"}
            </dl>
          </div>
        </div>
      `;
    } catch (err) {
      body.innerHTML = `<div class="empty-state"><p>فشل التحميل: ${err.message}</p></div>`;
    }
  }

  // KYC Review
  $(document).on("click", "[data-action='kyc-review']", (e) => {
    const vendorId = e.currentTarget.dataset.vendorId;
    const row = e.currentTarget.closest("tr");
    const name = row.querySelector("td strong").textContent;
    const kycStatus = row.querySelector("td:nth-child(3) .badge").textContent;

    $("#kycVendorId").value = vendorId;
    $("#kycVendorName").value = name;
    $("#kycCurrentStatus").value = kycStatus;
    $("#kycReason").value = "";
    openModal("kycReviewModal");
  });

  async function handleKycReview(e) {
    e.preventDefault();
    const vendorId = $("#kycVendorId").value;
    const approve = $("input[name='kycDecision']:checked")?.value === "approve";
    const reason = $("#kycReason").value.trim();

    if (!reason || reason.length < 5) { showToast("السبب يجب أن يكون 5 أحرف على الأقل"); return; }

    try {
      await api(`/admin/vendors/${vendorId}/kyc/review`, {
        method: "POST",
        body: JSON.stringify({ approve, reason })
      });
      showToast(approve ? "تمت الموافقة على KYC" : "تم رفض KYC");
      closeModal("kycReviewModal");
      loadVendors();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // Vendor Status Change
  $(document).on("click", "[data-action='vendor-status']", (e) => {
    const vendorId = e.currentTarget.dataset.vendorId;
    const row = e.currentTarget.closest("tr");
    const name = row.querySelector("td strong").textContent;

    $("#vsVendorId").value = vendorId;
    $("#vsVendorName").value = name;
    $("#vsNewStatus").value = row.querySelector("td:nth-child(2) .badge").textContent;
    $("#vsReason").value = "";
    openModal("vendorStatusModal");
  });

  async function handleVendorStatusChange(e) {
    e.preventDefault();
    const vendorId = $("#vsVendorId").value;
    const status = $("#vsNewStatus").value;
    const reason = $("#vsReason").value.trim();

    if (!reason || reason.length < 5) { showToast("السبب يجب أن يكون 5 أحرف على الأقل"); return; }

    try {
      await api(`/admin/vendors/${vendorId}/status`, {
        method: "POST",
        body: JSON.stringify({ status, reason })
      });
      showToast("تم تحديث حالة البائع");
      closeModal("vendorStatusModal");
      loadVendors();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // ============================================================
  // INVOICES
  // ============================================================
  async function loadInvoices(reset = false) {
    if (reset) currentPagination.invoices.offset = 0;
    const { offset } = currentPagination.invoices;
    const limit = 20;
    const status = $("#invoiceStatusFilter")?.value || "";
    const from = $("#invoiceFromDate")?.value || "";
    const to = $("#invoiceToDate")?.value || "";

    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) params.set("status", status);
    if (from) params.set("from", from);
    if (to) params.set("to", to);

    const res = await api(`/admin/invoices?${params}`);
    const invoices = res.data || [];
    const meta = res.meta || {};

    const tableContainer = $("#invoicesTable");
    tableContainer.innerHTML = renderInvoicesTable(invoices);

    renderPagination("invoicesPagination", meta, (page) => {
      currentPagination.invoices.offset = (page - 1) * limit;
      loadInvoices();
    });

    $("#invoiceBadge").textContent = meta.total_count || invoices.length;
    $("#invoiceBadge").hidden = !meta.total_count;
  }

  function renderInvoicesTable(invoices) {
    if (!invoices.length) return '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg><p>لا توجد فواتير</p></div>';

    const rows = invoices.map(inv => `
      <tr>
        <td>${safe(inv.number)}</td>
        <td><span class="badge badge-${inv.status}">${statusLabel(inv.status)}</span></td>
        <td>${safe(inv.organization_subscriptions?.organizations?.name || "—")}</td>
        <td>${fmtCurrency(inv.total_minor)}</td>
        <td>${fmtCurrency(inv.amount_due_minor)}</td>
        <td>${inv.issued_at ? new Date(inv.issued_at).toLocaleDateString("ar-SA") : "—"}</td>
        <td>${inv.due_at ? new Date(inv.due_at).toLocaleDateString("ar-SA") : "—"}</td>
        <td>${inv.paid_at ? new Date(inv.paid_at).toLocaleDateString("ar-SA") : "—"}</td>
        <td>
          <div class="table-actions">
            <button class="btn-icon" data-action="view-invoice" data-invoice-id="${inv.id}" title="عرض"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>
            ${inv.status === "open" ? `<button class="btn-icon" data-action="mark-paid" data-invoice-id="${inv.id}" title="تمييز كمدفوعة"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg></button>` : ""}
          </div>
        </td>
      </tr>
    `).join("");

    return `
      <table>
        <thead>
          <tr>
            <th>الرقم</th>
            <th>الحالة</th>
            <th>المؤسسة</th>
            <th>الإجمالي</th>
            <th>مستحق</th>
            <th>تاريخ الإصدار</th>
            <th>تاريخ الاستحقاق</th>
            <th>تاريخ الدفع</th>
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function statusLabel(status) {
    const labels = { draft: "مسودة", open: "مفتوحة", paid: "مدفوعة", void: "ملغاة", uncollectible: "غير قابلة للتحصيل" };
    return labels[status] || status;
  }

  // Mark invoice paid
  $(document).on("click", "[data-action='mark-paid']", (e) => {
    const invoiceId = e.currentTarget.dataset.invoiceId;
    const row = e.currentTarget.closest("tr");
    const number = row.cells[0].textContent;
    const amount = row.cells[3].textContent;

    $("#mipInvoiceId").value = invoiceId;
    $("#mipInvoiceNumber").value = number;
    $("#mipAmount").value = amount;
    $("#mipPaymentMethod").value = "";
    $("#mipProvider").value = "";
    $("#mipReference").value = "";
    $("#mipReason").value = "";
    openModal("markInvoicePaidModal");
  });

  async function handleMarkInvoicePaid(e) {
    e.preventDefault();
    const invoiceId = $("#mipInvoiceId").value;
    const body = {
      payment_method_id: $("#mipPaymentMethod").value || null,
      payment_provider: $("#mipProvider").value || null,
      payment_reference: $("#mipReference").value || null,
      reason: $("#mipReason").value.trim()
    };
    if (!body.reason || body.reason.length < 5) { showToast("السبب يجب أن يكون 5 أحرف على الأقل"); return; }

    try {
      await api(`/admin/invoices/${invoiceId}/mark-paid`, { method: "POST", body: JSON.stringify(body) });
      showToast("تم تمييز الفاتورة كمدفوعة");
      closeModal("markInvoicePaidModal");
      loadInvoices();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // ============================================================
  // REPORTS
  // ============================================================
  async function loadMrrReport() {
    const res = await api("/admin/reports/mrr");
    const data = res.data;

    $("#mrrMetrics").innerHTML = `
      <article class="metric-card">
        <div class="metric-label">إجمالي MRR</div>
        <div class="metric-value">${fmtCurrency(data.total_mrr_minor || 0)}</div>
      </article>
      ${Object.values(data.by_tier || {}).map(tier => `
        <article class="metric-card">
          <div class="metric-label">${tierLabel(tier.tier)}</div>
          <div class="metric-value">${fmtCurrency(tier.mrr_minor || 0)}</div>
          <div class="metric-change">${tier.subscription_count} اشتراكات</div>
        </article>
      `).join("")}
    `;

    $("#mrrTable").innerHTML = renderTable(data.breakdown || [], [
      { key: "tier", label: "المستوى", render: v => tierLabel(v.tier) },
      { key: "billing_interval", label: "الدورة", render: v => intervalLabel(v.billing_interval) },
      { key: "subscription_count", label: "الاشتراكات" },
      { key: "mrr_minor", label: "MRR", render: v => fmtCurrency(v.mrr_minor) }
    ]);
  }

  async function loadOrgHealthReport() {
    const res = await api("/admin/reports/org-health?limit=100");
    const orgs = res.data || [];
    $("#orgHealthTable").innerHTML = renderOrgsTable(orgs);
  }

  async function loadOnboardingReport() {
    const res = await api("/admin/reports/vendor-onboarding");
    const data = res.data;

    $("#onboardingMetrics").innerHTML = `
      <article class="metric-card">
        <div class="metric-label">إجمالي البائعين</div>
        <div class="metric-value">${fmt(data.total || 0)}</div>
      </article>
      ${Object.values(data.by_step || {}).map(step => `
        <article class="metric-card">
          <div class="metric-label">${kycLabel(step.step)}</div>
          <div class="metric-value">${fmt(step.count)}</div>
        </article>
      `).join("")}
    `;

    const vendors = data.pipeline || [];
    const tableHtml = renderTable(vendors, [
      { key: "display_name", label: "البائع" },
      { key: "vendor_type", label: "النوع" },
      { key: "kyc_status", label: "KYC", render: v => `<span class="badge badge-${v.kyc_status}">${kycLabel(v.kyc_status)}</span>` },
      { key: "current_step", label: "المرحلة", render: v => kycLabel(v.current_step) },
      { key: "progress_pct", label: "التقدم", render: v => `${v.progress_pct || 0}%` },
      { key: "kyc_submitted_at", label: "تاريخ التقديم", render: v => v.kyc_submitted_at ? new Date(v.kyc_submitted_at).toLocaleDateString("ar-SA") : "—" }
    ]);
    $("#onboardingTable").innerHTML = tableHtml;
  }

  // ============================================================
  // AUDIT LOG
  // ============================================================
  async function loadAuditLog(reset = false) {
    if (reset) currentPagination.audit.offset = 0;
    const { offset } = currentPagination.audit;
    const limit = 50;
    const action = $("#auditActionFilter")?.value || "";
    const target = $("#auditTargetFilter")?.value || "";
    const from = $("#auditFromDate")?.value || "";
    const to = $("#auditToDate")?.value || "";

    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (action) params.set("action", action);
    if (target) params.set("target_type", target);
    if (from) params.set("from", from);
    if (to) params.set("to", to);

    const res = await api(`/admin/audit-log?${params}`);
    const logs = res.data || [];
    const meta = res.meta || {};

    const tableContainer = $("#auditLogTable");
    tableContainer.innerHTML = renderAuditTable(logs);

    renderPagination("auditLogPagination", meta, (page) => {
      currentPagination.audit.offset = (page - 1) * limit;
      loadAuditLog();
    });
  }

  function renderAuditTable(logs) {
    if (!logs.length) return '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg><p>لا توجد سجلات</p></div>';

    const rows = logs.map(log => `
      <tr>
        <td>${new Date(log.created_at).toLocaleString("ar-SA")}</td>
        <td>${safe(log.profiles?.display_name || log.actor_id)}</td>
        <td><code>${safe(log.action)}</code></td>
        <td>${safe(log.target_type)}</td>
        <td><code>${safe(log.target_id)}</code></td>
        <td>${safe(log.reason)}</td>
        <td>${log.before_state ? "<button class='btn-icon' data-action='view-audit' data-key='before'>عرض</button>" : "—"}</td>
        <td>${log.after_state ? "<button class='btn-icon' data-action='view-audit' data-key='after'>عرض</button>" : "—"}</td>
      </tr>
    `).join("");

    return `
      <table>
        <thead>
          <tr>
            <th>التاريخ</th>
            <th>المسؤول</th>
            <th>الإجراء</th>
            <th>النوع المستهدف</th>
            <th>المعرف</th>
            <th>السبب</th>
            <th>الحالة السابقة</th>
            <th>الحالة الجديدة</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // ============================================================
  // IMPERSONATION
  // ============================================================
  async function loadImpersonation() {
    const [activeRes, historyRes] = await Promise.allSettled([
      api("/admin/impersonation/active"),
      api("/admin/audit-log?action=impersonate&limit=50")
    ]);

    if (activeRes.status === "fulfilled") {
      const active = activeRes.value.data || [];
      $("#activeImpersonationTable").innerHTML = renderImpersonationTable(active, true);
      $("#impersonationBadge").textContent = active.length;
      $("#impersonationBadge").hidden = !active.length;
    }

    if (historyRes.status === "fulfilled") {
      const history = historyRes.value.data || [];
      $("#impersonationHistoryTable").innerHTML = renderImpersonationTable(history, false);
    }
  }

  function renderImpersonationTable(sessions, isActive) {
    if (!sessions.length) return '<div class="empty-state"><p>لا توجد جلسات' + (isActive ? ' نشطة' : '') + '</p></div>';

    const rows = sessions.map(s => `
      <tr>
        <td>${s.admin?.display_name || s.admin_id}</td>
        <td>${s.target?.display_name || s.target_user_id}</td>
        <td>${s.org?.name || s.target_organization_id || "—"}</td>
        <td>${new Date(s.started_at).toLocaleString("ar-SA")}</td>
        <td>${s.expires_at ? new Date(s.expires_at).toLocaleString("ar-SA") : "—"}</td>
        <td>${isActive && s.ended_at ? new Date(s.ended_at).toLocaleString("ar-SA") : (isActive ? "نشطة" : (s.ended_at ? new Date(s.ended_at).toLocaleString("ar-SA") : "منتهية"))}</td>
        <td>${safe(s.reason)}</td>
        <td>${isActive && !s.ended_at ? `<button class="btn-icon danger" data-action="end-impersonation" data-session-id="${s.id}" title="إنهاء الجلسة"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg></button>` : ""}</td>
      </tr>
    `).join("");

    return `
      <table>
        <thead>
          <tr>
            <th>المسؤول</th>
            <th>المستخدم المستهدف</th>
            <th>المؤسسة</th>
            <th>البداية</th>
            <th>الانتهاء</th>
            <th>الحالة</th>
            <th>السبب</th>
            <th>إجراءات</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // Start impersonation
  $("#startImpersonationBtn")?.addEventListener("click", () => {
    $("#impTargetUserId").value = "";
    $("#impTargetOrgId").value = "";
    $("#impReason").value = "";
    $("#impDuration").value = "30";
    openModal("startImpersonationModal");
  });

  async function handleStartImpersonation(e) {
    e.preventDefault();
    const body = {
      target_user_id: $("#impTargetUserId").value.trim(),
      target_organization_id: $("#impTargetOrgId").value.trim() || null,
      reason: $("#impReason").value.trim(),
      duration_minutes: parseInt($("#impDuration").value, 10)
    };
    if (!body.target_user_id) { showToast("معرف المستخدم مطلوب"); return; }
    if (!body.reason || body.reason.length < 10) { showToast("السبب يجب أن يكون 10 أحرف على الأقل"); return; }

    try {
      const res = await api("/admin/impersonate", { method: "POST", body: JSON.stringify(body) });
      showToast("تم بدء جلسة انتحال الشخصية");
      closeModal("startImpersonationModal");
      loadImpersonation();
      // Show session details
      alert(`Session ID: ${res.data.id}\nExpires: ${new Date(res.data.expires_at).toLocaleString("ar-SA")}\n\nUse this session token to make requests as the target user.`);
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // End impersonation
  $(document).on("click", "[data-action='end-impersonation']", async (e) => {
    const sessionId = e.currentTarget.dataset.sessionId;
    if (!confirm("هل أنت متأكد من إنهاء هذه الجلسة؟")) return;

    try {
      await api(`/admin/impersonation/${sessionId}/end`, { method: "POST" });
      showToast("تم إنهاء الجلسة");
      loadImpersonation();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  });

  // ============================================================
  // PLANS
  // ============================================================
  async function loadPlans() {
    const res = await api("/admin/plans");
    const plans = res.data || [];

    const tableHtml = renderTable(plans, [
      { key: "code", label: "الكود" },
      { key: "name_ar", label: "الاسم" },
      { key: "tier", label: "المستوى", render: v => tierLabel(v.tier) },
      { key: "billing_interval", label: "الدورة", render: v => intervalLabel(v.billing_interval) },
      { key: "price_minor", label: "السعر", render: v => fmtCurrency(v.price_minor) },
      { key: "trial_days", label: "تجربة" },
      { key: "is_active", label: "نشطة", render: v => v.is_active ? "✅" : "❌" },
      { key: "is_public", label: "عامة", render: v => v.is_public ? "✅" : "❌" },
      { key: "sort_order", label: "الترتيب" },
      { key: "", label: "إجراءات", render: v => `
        <div class="table-actions">
          <button class="btn-icon" data-action="edit-plan" data-plan='${JSON.stringify(v).replace(/'/g, "&#39;")}' title="تعديل"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
        </div>
      ` }
    ]);
    $("#plansTable").innerHTML = tableHtml;
  }

  // Create plan
  $("#createPlanBtn")?.addEventListener("click", () => {
    resetPlanForm();
    $("#planModalTitle").textContent = "إضافة خطة";
    openModal("planModal");
  });

  // Edit plan
  $(document).on("click", "[data-action='edit-plan']", (e) => {
    const plan = JSON.parse(e.currentTarget.dataset.plan);
    fillPlanForm(plan);
    $("#planModalTitle").textContent = "تعديل الخطة";
    openModal("planModal");
  });

  function resetPlanForm() {
    $("#planForm").reset();
    $("#planId").value = "";
    $("#planActive").checked = true;
    $("#planPublic").checked = true;
    $("#planTrialDays").value = "0";
    $("#planFeatures").value = '{"custom_domain": false, "api_access": false, "priority_support": false}';
  }

  function fillPlanForm(plan) {
    $("#planId").value = plan.id;
    $("#planCode").value = plan.code;
    $("#planNameAr").value = plan.name_ar;
    $("#planNameEn").value = plan.name_en || "";
    $("#planTier").value = plan.tier;
    $("#planInterval").value = plan.billing_interval;
    $("#planPrice").value = plan.price_minor;
    $("#planTrialDays").value = plan.trial_days;
    $("#planMaxProducts").value = plan.max_products_published || "";
    $("#planMaxServices").value = plan.max_services_published || "";
    $("#planMaxStorage").value = plan.max_storage_gb || "";
    $("#planMaxSeats").value = plan.max_staff_seats || "";
    $("#planMaxStores").value = plan.max_vendor_stores || "";
    $("#planMaxOrders").value = plan.max_monthly_orders || "";
    $("#planFeatures").value = JSON.stringify(plan.features || {}, null, 2);
    $("#planActive").checked = plan.is_active;
    $("#planPublic").checked = plan.is_public;
    $("#planSortOrder").value = plan.sort_order;
  }

  async function handlePlanSave(e) {
    e.preventDefault();
    const id = $("#planId").value;
    const body = {
      code: $("#planCode").value.trim(),
      name_ar: $("#planNameAr").value.trim(),
      name_en: $("#planNameEn").value.trim() || null,
      tier: $("#planTier").value,
      billing_interval: $("#planInterval").value,
      price_minor: parseInt($("#planPrice").value, 10),
      trial_days: parseInt($("#planTrialDays").value, 10) || 0,
      max_products_published: $("#planMaxProducts").value ? parseInt($("#planMaxProducts").value, 10) : null,
      max_services_published: $("#planMaxServices").value ? parseInt($("#planMaxServices").value, 10) : null,
      max_storage_gb: $("#planMaxStorage").value ? parseInt($("#planMaxStorage").value, 10) : null,
      max_bandwidth_gb: null,
      max_api_calls_per_month: null,
      max_staff_seats: $("#planMaxSeats").value ? parseInt($("#planMaxSeats").value, 10) : null,
      max_vendor_stores: $("#planMaxStores").value ? parseInt($("#planMaxStores").value, 10) : null,
      max_monthly_orders: $("#planMaxOrders").value ? parseInt($("#planMaxOrders").value, 10) : null,
      max_monthly_revenue_minor: null,
      features: JSON.parse($("#planFeatures").value || "{}"),
      is_active: $("#planActive").checked,
      is_public: $("#planPublic").checked,
      sort_order: parseInt($("#planSortOrder").value || "0", 10)
    };

    if (!body.code || !body.name_ar) { showToast("الكود والاسم بالعربية مطلوبان"); return; }

    try {
      if (id) {
        await api(`/admin/plans/${id}`, { method: "PATCH", body: JSON.stringify(body) });
        showToast("تم تحديث الخطة");
      } else {
        await api("/admin/plans", { method: "POST", body: JSON.stringify(body) });
        showToast("تم إنشاء الخطة");
      }
      closeModal("planModal");
      loadPlans();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // ============================================================
  // ORG ACTIONS: CHANGE PLAN, CANCEL SUB
  // ============================================================
  $(document).on("click", "[data-action='change-plan']", async (e) => {
    const orgId = e.currentTarget.dataset.orgId;
    await openChangePlanModal(orgId);
  });

  async function openChangePlanModal(orgId) {
    // Load org details
    const res = await api(`/admin/organizations/${orgId}`);
    const d = res.data;
    const org = d.organization;
    const sub = d.subscription;

    // Load plans for select
    const plansRes = await api("/admin/plans");
    const plans = plansRes.data || [];

    $("#cpOrgId").value = orgId;
    $("#cpOrgName").value = org.organization_name;
    $("#cpCurrentPlan").value = sub ? `${sub.plan_code} (${sub.plan_tier})` : "لا يوجد";
    $("#cpNewPlan").innerHTML = plans.map(p => `<option value="${p.id}">${p.name_ar} (${p.tier}, ${intervalLabel(p.billing_interval)}) - ${fmtCurrency(p.price_minor)}/${p.billing_interval === "yearly" ? "سنة" : p.billing_interval === "quarterly" ? "ربع سنة" : "شهر"}</option>`).join("");
    $("#cpProrate").checked = true;
    $("#cpReason").value = "";

    openModal("changePlanModal");
  }

  async function handleChangePlan(e) {
    e.preventDefault();
    const orgId = $("#cpOrgId").value;
    const planId = $("#cpNewPlan").value;
    const prorate = $("#cpProrate").checked;
    const reason = $("#cpReason").value.trim();

    if (!reason || reason.length < 5) { showToast("السبب يجب أن يكون 5 أحرف على الأقل"); return; }

    try {
      await api(`/admin/organizations/${orgId}/subscription/change-plan`, {
        method: "POST",
        body: JSON.stringify({ plan_id: planId, prorate, reason })
      });
      showToast("تم تغيير الخطة بنجاح");
      closeModal("changePlanModal");
      loadOrganizations();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // Cancel subscription
  $(document).on("click", "[data-action='cancel-sub']", (e) => {
    const orgId = e.currentTarget.dataset.orgId;
    const row = e.currentTarget.closest("tr");
    const name = row.cells[0].textContent;

    $("#csOrgId").value = orgId;
    $("#csOrgName").value = name;
    $("#csImmediate").checked = false;
    $("#csReason").value = "";
    openModal("cancelSubModal");
  });

  async function handleCancelSubscription(e) {
    e.preventDefault();
    const orgId = $("#csOrgId").value;
    const immediate = $("#csImmediate").checked;
    const reason = $("#csReason").value.trim();

    if (!reason || reason.length < 5) { showToast("السبب يجب أن يكون 5 أحرف على الأقل"); return; }
    if (!confirm("هل أنت متأكد من إلغاء الاشتراك؟ لا يمكن التراجع.")) return;

    try {
      await api(`/admin/organizations/${orgId}/subscription/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason, immediate })
      });
      showToast(immediate ? "تم إلغاء الاشتراك فوراً" : "سيتم إلغاء الاشتراك في نهاية الدورة");
      closeModal("cancelSubModal");
      loadOrganizations();
    } catch (err) {
      showToast(`فشل: ${err.message}`);
    }
  }

  // ============================================================
  // HELPERS
  // ============================================================
  function renderTable(data, columns) {
    if (!data.length) return '<div class="empty-state"><p>لا توجد بيانات</p></div>';

    const head = columns.map(c => `<th>${c.label}</th>`).join("");
    const rows = data.map(row => {
      const cells = columns.map(c => {
        const val = row[c.key];
        if (c.render) return `<td>${c.render(row)}</td>`;
        if (typeof val === "number" && c.key.includes("minor")) return `<td>${fmtCurrency(val)}</td>`;
        if (val instanceof Date) return `<td>${val.toLocaleDateString("ar-SA")}</td>`;
        if (typeof val === "object" && val !== null) return `<td><pre>${safe(JSON.stringify(val))}</pre></td>`;
        return `<td>${safe(val)}</td>`;
      }).join("");
      return `<tr>${cells}</tr>`;
    }).join("");

    return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  function renderMembersTable(members) {
    if (!members.length) return '<div class="empty-state"><p>لا يوجد أعضاء</p></div>';
    return renderTable(members, [
      { key: "profiles?.display_name", label: "الاسم", render: v => v?.profiles?.display_name || v?.user_id },
      { key: "profiles?.email", label: "البريد", render: v => v?.profiles?.email || "—" },
      { key: "role", label: "الدور", render: v => `<span class="badge">${roleLabel(v.role)}</span>` },
      { key: "status", label: "الحالة", render: v => `<span class="badge badge-${v.status}">${v.status}</span>` },
      { key: "created_at", label: "تاريخ الانضمام", render: v => v.created_at ? new Date(v.created_at).toLocaleDateString("ar-SA") : "—" }
    ]);
  }

  function roleLabel(role) {
    const labels = { owner: "مالك", manager: "مدير", member: "عضو", accountant_viewer: "محاسب" };
    return labels[role] || role;
  }

  function tierLabel(tier) {
    const labels = { starter: "البداية", growth: "النمو", professional: "احترافي", enterprise: "مؤسسي", custom: "مخصص" };
    return labels[tier] || tier;
  }

  function intervalLabel(interval) {
    const labels = { monthly: "شهري", quarterly: "ربع سنوي", yearly: "سنوي" };
    return labels[interval] || interval;
  }

  function renderPagination(containerId, meta, onPageChange) {
    const container = $(`#${containerId}`);
    if (!container) return;
    const total = meta.total_count || 0;
    const limit = meta.limit || 20;
    const offset = meta.offset || 0;
    const currentPage = Math.floor(offset / limit) + 1;
    const totalPages = Math.ceil(total / limit);

    if (totalPages <= 1) { container.innerHTML = ""; return; }

    let html = "";
    if (currentPage > 1) html += `<button class="btn" data-page="${currentPage - 1}">السابق</button>`;
    html += `<span class="page-info">صفحة ${currentPage} من ${totalPages} (${total} نتيجة)</span>`;
    if (currentPage < totalPages) html += `<button class="btn" data-page="${currentPage + 1}">التالي</button>`;
    container.innerHTML = html;

    container.querySelectorAll("[data-page]").forEach(btn => {
      btn.addEventListener("click", () => onPageChange(parseInt(btn.dataset.page, 10)));
    });
  }

  // ============================================================
  // FILTER HANDLERS
  // ============================================================
  $$("#orgStatusFilter, #orgPlanFilter, #vendorStatusFilter, #vendorKycFilter, #invoiceStatusFilter, #auditActionFilter, #auditTargetFilter").forEach(el => {
    el?.addEventListener("change", () => {
      const section = document.querySelector(".page-section.active");
      if (section) loadSectionData(section.id.replace("section-", ""));
    });
  });

  $$("#invoiceFromDate, #invoiceToDate, #auditFromDate, #auditToDate").forEach(el => {
    el?.addEventListener("change", () => {
      const section = document.querySelector(".page-section.active");
      if (section) loadSectionData(section.id.replace("section-", ""));
    });
  });

  // Search debounce
  let searchTimer;
  $("#globalSearch")?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const section = document.querySelector(".page-section.active");
      if (section) loadSectionData(section.id.replace("section-", ""), true);
    }, 300);
  });

  // Refresh buttons
  $("#refreshOverview")?.addEventListener("click", () => loadOverview());

  // ============================================================
  // INIT
  // ============================================================
  document.addEventListener("DOMContentLoaded", () => {
    // Check for token in URL (for impersonation)
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get("token");
    if (token) {
      localStorage.setItem("admin_token", token);
      urlParams.delete("token");
      window.history.replaceState({}, "", `${window.location.pathname}?${urlParams.toString()}`);
    }

    // Load initial section
    const initialSection = urlParams.get("section") || "overview";
    showSection(initialSection);
  });

  // Expose for debugging
  window.AdminDashboard = { api, showToast, openModal, closeModal, loadSectionData };

  // Fix event delegation for dynamically added elements
  // Using event delegation on document
  document.addEventListener("click", (e) => {
    // Handle all data-action buttons
    const actionBtn = e.target.closest("[data-action]");
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      // Actions are handled by specific event listeners above
    }
  });

})();