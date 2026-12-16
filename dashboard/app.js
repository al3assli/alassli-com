/* alassli — تفاعلات لوحة المتجر */
/* بوابة الجلسة: الدخول عبر بوابة المطورين في store.html */
fetch("/auth.php?action=check", { credentials: "same-origin" })
  .then(function (r) { if (!r.ok) window.location.replace("/store.html"); })
  .catch(function () { window.location.replace("/store.html"); });
(function () {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const toast = $("#toast");
  let toastTimer;
  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  // أي زر يحمل data-toast يعرض رسالة
  $$("[data-toast]").forEach((button) => {
    button.addEventListener("click", () => showToast(button.dataset.toast));
  });

  // تنقل الأقسام
  const pageTitle = $("#pageTitle");
  const crumbCurrent = $("#crumbCurrent");
  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".nav-item").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      const section = button.dataset.section;
      if (pageTitle) pageTitle.textContent = section;
      if (crumbCurrent) crumbCurrent.textContent = section;
      activateView(VIEW_MAP[section] || "overview");
      closeSidebar();
    });
  });

  // تصفية الكتالوج
  $$(".filter").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".filter").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      const filter = button.dataset.filter;
      $$(".product-card").forEach((card) => {
        card.classList.toggle("hidden", filter !== "all" && card.dataset.type !== filter);
      });
    });
  });

  // البحث في الكتالوج
  const searchInput = $("#globalSearch");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      const query = searchInput.value.trim().toLocaleLowerCase("ar");
      $$(".product-card").forEach((card) => {
        const name = (card.dataset.name || "").toLocaleLowerCase("ar");
        card.classList.toggle("hidden", Boolean(query) && !name.includes(query));
      });
      $$(".dash-table tbody tr").forEach((row) => {
        row.style.display = !query || row.textContent.toLocaleLowerCase("ar").includes(query) ? "" : "none";
      });
    });

    // اختصار Cmd/Ctrl + K
    document.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.focus();
      }
    });
  }

  // تبديل طريقة عرض الكتالوج
  const productGrid = $("#productGrid");
  $$(".view-toggle button").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".view-toggle button").forEach((item) => item.classList.remove("selected"));
      button.classList.add("selected");
      if (productGrid) productGrid.classList.toggle("list-view", button.dataset.view === "list");
    });
  });

  // تبديل مؤشر الرسم البياني
  $$(".chart-tabs button").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".chart-tabs button").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.chartMode = button.dataset.chart || "sales";
      renderChart();
    });
  });

  // الشريط الجانبي على الشاشات الصغيرة
  const sidebar = $("#sidebar");
  const overlay = $("#sidebarOverlay");
  function openSidebar() {
    sidebar?.classList.add("open");
    overlay?.classList.add("show");
  }
  function closeSidebar() {
    sidebar?.classList.remove("open");
    overlay?.classList.remove("show");
  }
  $("#mobileMenu")?.addEventListener("click", openSidebar);
  overlay?.addEventListener("click", closeSidebar);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSidebar();
  });

  const newProduct = $("#newProduct");
  if (newProduct) newProduct.addEventListener("click", () => openProductModal());

  // ---------- بيانات لوحة التشغيل من API ----------
  const fmt = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
  const safe = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function sparkPath(values, w = 120, h = 32) {
    const min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
    return values.map((v, i) => `${i === 0 ? "M" : "L"}${(i / (values.length - 1) * w).toFixed(1)} ${(h - 4 - ((v - min) / range) * (h - 8)).toFixed(1)}`).join(" ");
  }

  const EMPTY_MARKET = { channels: [], weekly_sales_minor: [], sector_growth_pct: null, average_order_minor: null, market_penetration_pct: null };
  const pct = (v) => (v === null || v === undefined) ? "—" : `${v >= 0 ? "+" : ""}${v}%`;

  function renderMetrics(list) {
    $$(".metric-card").forEach((card) => {
      const m = list.find((x) => x.key === card.dataset.metric);
      const valueEl = $(".metric-value", card);
      const change = $(".change", card);
      const sparkEl = $(".spark path", card);
      if (!m) {
        if (valueEl) valueEl.textContent = "—";
        if (change) { change.textContent = "—"; change.classList.remove("up", "down"); }
        if (sparkEl) sparkEl.setAttribute("d", "");
        return;
      }
      const value = Number(m.value_minor) / 100;
      if (valueEl) valueEl.innerHTML = Number.isFinite(value)
        ? `${fmt(value)}${m.unit === "currency" ? ' <small>ر.س</small>' : ""}`
        : "—";
      if (change) {
        change.textContent = pct(m.change_pct);
        change.classList.toggle("down", Number(m.change_pct) < 0);
        change.classList.toggle("up", Number(m.change_pct) >= 0);
      }
      if (sparkEl && Array.isArray(m.trend)) sparkEl.setAttribute("d", sparkPath(m.trend));
    });
  }

  function renderMarket(data) {
    const channels = Array.isArray(data.channels) ? data.channels : [];
    const bars = $("#shareBars");
    if (bars) bars.innerHTML = channels.length
      ? channels.map((c) => `
        <div class="bar-row"><span>${safe(c.label)}</span><div class="bar"><i style="--w:${Number(c.share) || 0}%"></i></div><b>${Number(c.share) || 0}%</b></div>
      `).join("")
      : '<p class="empty-note">لا توجد بيانات قنوات متاحة.</p>';

    const growth = $("#growthBars");
    if (growth) {
      const values = Array.isArray(data.weekly_sales_minor) ? data.weekly_sales_minor : [];
      if (!values.length) {
        growth.innerHTML = '<p class="empty-note">لا توجد بيانات مبيعات أسبوعية.</p>';
      } else {
        const min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
        growth.innerHTML = values.map((v) => `<span style="height:${(35 + ((v - min) / range) * 75).toFixed(0)}px" title="${fmt(Number(v) / 100)} ر.س"></span>`).join("");
      }
    }

    const growthPct = $("#growthPct");
    if (growthPct) growthPct.textContent = pct(data.sector_growth_pct);

    const avg = $("#avgOrder");
    if (avg) avg.innerHTML = (data.average_order_minor === null || data.average_order_minor === undefined)
      ? "—" : `${fmt(Math.round(Number(data.average_order_minor) / 100))} <small>ر.س</small>`;

    const ring = $(".market-ring b");
    if (ring) ring.textContent = (data.market_penetration_pct === null || data.market_penetration_pct === undefined)
      ? "—" : `${data.market_penetration_pct}%`;
  }

  // ---------- إكمال اللوحة: العروض والبيانات الحقيقية ----------
  const VIEW_MAP = {
    "نظرة عامة": "overview",
    "المنتجات": "catalog",
    "الطلبات": "orders",
    "العملاء": "customers",
    "التقييمات": "reviews",
    "الكتالوج": "catalog",
    "مكتبة الحزم": "packages",
    "البائعون": "vendors",
    "العمولات": "commissions",
    "المخزون": "inventory",
    "التسليمات": "deliveries",
    "الفواتير": "invoices",
    "التقارير": "reports"
  };
  const state = { overview: null, account: null, loaded: {}, chartMode: "sales", view: "overview" };

  const money = (v) => `${fmt(Number(v) || 0)} ر.س`;
  function fdate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("ar", { year: "numeric", month: "short", day: "numeric" });
  }
  const TYPE_LABEL = { digital: "منتج رقمي", service: "خدمة تقنية", project: "مشروع مخصص" };
  const typeLabel = (t) => TYPE_LABEL[t] || safe(t || "—");
  const normType = (t) => (["digital", "service", "project"].includes(t) ? t : "service");
  function statusPill(status) {
    const s = String(status || "").toLowerCase();
    let cls = "progress";
    if (["completed", "complete", "done", "paid", "delivered"].includes(s)) cls = "done";
    else if (["pending", "new", "created"].includes(s)) cls = "pending";
    else if (["canceled", "cancelled"].includes(s)) cls = "canceled";
    else if (["shipped", "dispatched", "ready", "preparing"].includes(s)) cls = "shipped";
    return `<span class="status ${cls}">${safe(status || "—")}</span>`;
  }

  async function apiGet(action, params = {}) {
    const qs = new URLSearchParams({ action, ...params });
    const res = await fetch(`/dashboard-api.php?${qs}`, { credentials: "same-origin" });
    if (res.status === 401) { window.location.replace("/store.html"); throw new Error("unauthorized"); }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) throw new Error(json.error || "api");
    return json.data || {};
  }

  function renderCatalogCards(items) {
    const grid = $("#productGrid");
    const empty = $("#catalogEmpty");
    if (!grid) return;
    const glyph = { digital: "◫", service: "</>", project: "▰" };
    const art = { digital: "art-dashboard", service: "art-code", project: "art-project" };
    grid.innerHTML = (items || []).map((it) => {
      const t = normType(it.type);
      return `<article class="product-card" data-type="${t}" data-name="${safe(it.desc)}">
        <span class="tag tag-cyan">${safe(TYPE_LABEL[t])}</span>
        <div class="product-art ${art[t]}"><span class="art-glyph">${glyph[t]}</span></div>
        <div class="product-info"><h3>${safe(it.desc)}</h3>
        <div class="product-meta"><strong>${it.price === null || it.price === undefined ? "—" : money(it.price)}</strong><span>كمية: ${safe(it.qty ?? "—")}</span></div></div>
      </article>`;
    }).join("");
    if (empty) empty.style.display = items && items.length ? "none" : "";
  }

  function renderRecentOrders(list) {
    const box = $("#recentOrders");
    if (!box) return;
    if (!list || !list.length) {
      box.innerHTML = '<p class="empty-note panel-empty">لا توجد طلبات حديثة.</p>';
      return;
    }
    box.innerHTML = `<div class="order-list">${list.map((o) => `
      <div class="order-row">
        <span class="order-id">#${safe(o.number || String(o.id || "").slice(0, 8))}</span>
        <span class="order-customer">${safe(o.client_name)} · ${fdate(o.created_at)}</span>
        <strong>${o.total === null || o.total === undefined ? "—" : money(o.total)}</strong>
        ${statusPill(o.status)}
      </div>`).join("")}</div>`;
  }

  function renderChannels(channels) {
    const box = $("#channelsList");
    if (!box) return;
    box.innerHTML = channels && channels.length
      ? channels.map((c) => `<div class="bar-row"><span>${safe(c.label)}</span><div class="bar"><i style="--w:${Number(c.share) || 0}%"></i></div><b>${Number(c.share) || 0}%</b></div>`).join("")
      : '<p class="empty-note panel-empty">لا توجد بيانات قنوات متاحة.</p>';
  }

  function renderChart() {
    const chart = $("#salesChart");
    const empty = $("#chartEmpty");
    if (!chart) return;
    const daily = state.overview && Array.isArray(state.overview.daily) ? state.overview.daily : [];
    const period = Number(($("#chartPeriod") || {}).value || 7) === 30 ? 30 : 7;
    const rows = daily.slice(-period);
    if (state.chartMode === "tickets" || !rows.length) {
      chart.hidden = true;
      if (empty) { empty.hidden = false; empty.textContent = state.chartMode === "tickets" ? "لا توجد بيانات تذاكر." : "لا توجد بيانات مبيعات متاحة."; }
      return;
    }
    const values = rows.map((r) => state.chartMode === "orders" ? Number(r.orders) || 0 : Number(r.sales) || 0);
    if (values.every((v) => !v)) {
      chart.hidden = true;
      if (empty) { empty.hidden = false; empty.textContent = "لا توجد بيانات مبيعات متاحة."; }
      return;
    }
    const max = Math.max(...values, 1);
    chart.innerHTML = values.map((v) => `<span style="height:${Math.max(4, Math.round((v / max) * 100))}%" title="${state.chartMode === "orders" ? v + " طلب" : money(v)}"></span>`).join("");
    chart.hidden = false;
    if (empty) empty.hidden = true;
  }

  function fillAccount(account) {
    if (!account) return;
    state.account = account;
    const mb = $("#menuBusiness"), mu = $("#menuUsername");
    if (mb) mb.textContent = account.businessName || "—";
    if (mu) mu.textContent = account.username || "—";
    const sb = $("#setBusiness"), su = $("#setUsername"), sr = $("#setRole");
    if (sb) sb.textContent = account.businessName || "—";
    if (su) su.textContent = account.username || "—";
    if (sr) sr.textContent = account.isAdmin ? "مدير المنصة" : "حساب منشأة";
  }

  async function loadOverview() {
    try {
      const data = await apiGet("overview");
      state.overview = data;
      renderMetrics(Array.isArray(data.metrics) ? data.metrics : []);
      renderMarket(data.market || EMPTY_MARKET);
      renderCatalogCards(data.catalog || []);
      renderRecentOrders(data.orders || []);
      renderChannels((data.market || {}).channels || []);
      renderChart();
      fillAccount(data.account);
      const sync = $("#syncStatus");
      if (sync) sync.textContent = "متصل بقاعدة البيانات";
      const t = data.totals || {};
      const it = $("#insightTitle"), ix = $("#insightText");
      if (it && t.orders_30d) it.textContent = `${fmt(t.orders_30d)} طلبًا خلال آخر 30 يومًا`;
      if (ix && t.sales_30d !== undefined) ix.textContent = `مبيعات الطلبات ${money(t.sales_30d)} · فواتير بقيمة ${money(t.invoices_total || 0)} · ${fmt(t.customers_30d || 0)} عميلًا جديدًا.`;
      if (state.loaded.reports) renderReportRows();
      if (state.loaded.commissions) fillCommissionStats();
    } catch (e) {
      const sync = $("#syncStatus");
      if (sync) sync.textContent = "تعذر الاتصال بقاعدة البيانات";
    }
  }

  function rowsHtml(rows, render) {
    return rows.map(render).join("");
  }
  function setRows(tbodyId, emptyId, rows, render) {
    const tb = document.getElementById(tbodyId);
    const em = document.getElementById(emptyId);
    if (tb) tb.innerHTML = rowsHtml(rows, render);
    if (em) em.style.display = rows.length ? "none" : "";
  }

  function renderReportRows() {
    const daily = state.overview && Array.isArray(state.overview.daily) ? state.overview.daily.slice(-7) : [];
    setRows("reportRows", "reportEmpty", daily, (r) => `<tr><td>${safe(r.date)}</td><td class="num">${fmt(Number(r.sales) || 0)}</td><td class="num">${fmt(Number(r.orders) || 0)}</td><td class="num">${fmt(Number(r.customers) || 0)}</td></tr>`);
  }

  function fillCommissionStats() {
    const t = (state.overview || {}).totals || {};
    const a = $("#commInvoicesTotal"), b = $("#commOrdersTotal");
    if (a) a.textContent = money(t.invoices_total || 0);
    if (b) b.textContent = money(t.sales_30d || 0);
  }

  async function ensureView(key) {
    if (state.loaded[key]) return;
    state.loaded[key] = true;
    try {
      if (key === "packages") {
        const d = await apiGet("packages");
        renderPackages(d.packages || []);
      } else if (key === "catalog") {
        const d = await apiGet("catalog", { limit: 200 });
        const items = d.items || [];
        setRows("catalogRows", "catalogViewEmpty", items, (it) => `<tr data-name="${safe(it.desc)}"><td>${safe(it.desc)}</td><td>${typeLabel(it.type)}</td><td class="num">${it.price === null || it.price === undefined ? "—" : fmt(Number(it.price) || 0)}</td><td class="num">${safe(it.qty ?? "—")}</td><td>${safe(it.business_name || "—")}</td><td>${fdate(it.createdAt)}</td></tr>`);
      } else if (key === "orders" || key === "deliveries") {
        const d = await apiGet("orders", { limit: 100 });
        const items = d.items || [];
        if (key === "orders") {
          setRows("ordersRows", "ordersEmpty", items, (o) => `<tr><td>#${safe(o.number || String(o.id || "").slice(0, 8))}</td><td>${safe(o.client_name)}</td><td>${safe(o.client_phone || "—")}</td><td class="num">${o.total === null || o.total === undefined ? "—" : fmt(Number(o.total) || 0)}</td><td>${statusPill(o.status)}</td><td>${safe(o.fulfillment || "—")}</td><td>${fdate(o.created_at)}</td></tr>`);
        } else {
          setRows("deliveriesRows", "deliveriesEmpty", items, (o) => `<tr><td>#${safe(o.number || String(o.id || "").slice(0, 8))}</td><td>${safe(o.client_name)}</td><td>${safe(o.delivery_address || "—")}</td><td>${safe(o.fulfillment || "—")}</td><td>${statusPill(o.status)}</td><td>${fdate(o.created_at)}</td></tr>`);
        }
      } else if (key === "customers") {
        const d = await apiGet("customers", { limit: 100 });
        setRows("customersRows", "customersEmpty", d.items || [], (c) => `<tr><td>${safe(c.name)}</td><td>${safe(c.phone || "—")}</td><td>${safe(c.email || "—")}</td><td>${safe(c.address || "—")}</td><td>${fdate(c.created_at)}</td></tr>`);
      } else if (key === "vendors") {
        const d = await apiGet("businesses", { limit: 100 });
        setRows("vendorsRows", "vendorsEmpty", d.items || [], (b) => `<tr><td>${safe(b.businessName || "—")}</td><td dir="ltr">${safe(b.username || "—")}</td><td>${safe(b.subscriptionPlan || "—")}</td><td>${safe(b.subscriptionStatus || "—")}</td><td>${statusPill(b.status)}${b.isAdmin ? ' <span class="status done">مدير</span>' : ""}</td><td dir="ltr">${safe(b.store_slug || "—")}</td></tr>`);
      } else if (key === "inventory") {
        const d = await apiGet("catalog", { limit: 200 });
        setRows("inventoryRows", "inventoryEmpty", d.items || [], (it) => {
          const q = it.qty === null || it.qty === undefined ? null : Number(it.qty);
          const [label, cls] = q === null ? ["غير محدد", ""] : q <= 0 ? ["نافد", "out"] : q <= 5 ? ["منخفض", "low"] : ["متوفر", "ok"];
          return `<tr data-name="${safe(it.desc)}"><td>${safe(it.desc)}</td><td>${typeLabel(it.type)}</td><td class="num dash-stock ${cls}">${q === null ? "—" : q} (${label})</td><td class="num">${it.price === null || it.price === undefined ? "—" : fmt(Number(it.price) || 0)}</td><td>${safe(it.business_name || "—")}</td></tr>`;
        });
      } else if (key === "invoices") {
        const d = await apiGet("invoices", { limit: 100 });
        setRows("invoicesRows", "invoicesEmpty", d.items || [], (iv) => `<tr><td dir="ltr">${safe(iv.number || String(iv.id || "").slice(0, 12))}</td><td>${safe(iv.clientName || "—")}</td><td>${fdate(iv.date || iv.createdAt)}</td><td>${statusPill(iv.status)}</td><td class="num">${iv.total === null || iv.total === undefined ? "—" : fmt(Number(iv.total) || 0)}</td></tr>`);
      } else if (key === "commissions") {
        if (!state.overview) await loadOverview();
        const d = await apiGet("payments", { limit: 50 });
        const items = d.items || [];
        const c = $("#commPaymentsCount");
        if (c) c.textContent = fmt(items.length);
        fillCommissionStats();
        setRows("paymentsRows", "paymentsEmpty", items, (p) => `<tr><td dir="ltr">${safe(String(p.invoice_id || "—").slice(0, 14))}…</td><td>${safe(p.from_status || "—")}</td><td>${statusPill(p.to_status)}</td><td>${safe(p.source || "—")}</td><td>${fdate(p.changed_at)}</td></tr>`);
      } else if (key === "reports") {
        if (!state.overview) await loadOverview();
        renderReportRows();
      } else if (key === "settings") {
        const res = await fetch("/auth.php?action=check", { credentials: "same-origin" });
        const j = await res.json().catch(() => ({}));
        if (j.ok) fillAccount(j);
      }
    } catch (e) {
      state.loaded[key] = false;
      showToast("تعذر تحميل بيانات هذا القسم");
    }
  }

  function activateView(key) {
    state.view = key;
    const keys = ["overview", "catalog", "packages", "orders", "customers", "reviews", "vendors", "commissions", "inventory", "deliveries", "invoices", "reports", "settings"];
    keys.forEach((k) => {
      const el = document.getElementById("view-" + k);
      if (el) el.hidden = k !== key;
    });
    ensureView(key);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goTo(key) {
    const label = Object.keys(VIEW_MAP).find((k) => VIEW_MAP[k] === key);
    const btn = $$(".nav-item").find((b) => b.dataset.section === label);
    if (btn) btn.click();
    else activateView(key);
  }

  // أزرار الانتقال والإجراءات السريعة
  document.addEventListener("click", (event) => {
    const gotoBtn = event.target.closest("[data-goto]");
    if (gotoBtn) { goTo(gotoBtn.dataset.goto); return; }
    const actBtn = event.target.closest("[data-action]");
    if (!actBtn) return;
    const a = actBtn.dataset.action;
    if (a === "new-product") openProductModal();
    else if (a === "goto-orders") goTo("orders");
    else if (a === "goto-inventory") goTo("inventory");
    else if (a === "goto-invoices") goTo("invoices");
  });

  // نافذة منتج جديد
  const productModal = $("#productModal");
  const productForm = $("#productForm");
  function openProductModal() {
    if (!productModal) return;
    productModal.hidden = false;
    const st = $("#pmStatus");
    if (st) st.textContent = "";
    const d = $("#pmDesc");
    if (d) d.focus();
  }
  function closeProductModal() { if (productModal) productModal.hidden = true; }
  $("#pmClose")?.addEventListener("click", closeProductModal);
  $("#pmCancel")?.addEventListener("click", closeProductModal);
  productModal?.addEventListener("click", (e) => { if (e.target === productModal) closeProductModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeProductModal(); const m = $("#accountMenu"); if (m) m.hidden = true; } });
  productForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const st = $("#pmStatus");
    const fd = new FormData(productForm);
    try {
      const res = await fetch("/dashboard-api.php?action=create_product", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ desc: fd.get("desc"), type: fd.get("type"), price: Number(fd.get("price")), qty: Number(fd.get("qty") || 0) })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      if (st) st.textContent = "تم إنشاء المنتج بنجاح.";
      showToast("تم إنشاء المنتج");
      productForm.reset();
      state.loaded.catalog = false;
      state.loaded.inventory = false;
      closeProductModal();
      loadOverview();
      if (state.view === "catalog" || state.view === "inventory") { state.loaded[state.view] = false; ensureView(state.view); }
    } catch (e) {
      if (st) st.textContent = "تعذر إنشاء المنتج. تحقق من الحقول وحاول مجددًا.";
    }
  });

  // قائمة الحساب وتسجيل الخروج
  const accountMenu = $("#accountMenu");
  $("#avatarBtn")?.addEventListener("click", async (event) => {
    event.stopPropagation();
    if (!state.account) {
      try {
        const res = await fetch("/auth.php?action=check", { credentials: "same-origin" });
        const j = await res.json().catch(() => ({}));
        if (j.ok) fillAccount(j);
      } catch (e) {}
    }
    if (accountMenu) accountMenu.hidden = !accountMenu.hidden;
  });
  document.addEventListener("click", (event) => {
    if (accountMenu && !accountMenu.hidden && !event.target.closest("#accountMenu")) accountMenu.hidden = true;
  });
  async function doLogout() {
    try { await fetch("/auth.php?action=logout", { credentials: "same-origin" }); } catch (e) {}
    window.location.assign("/store.html");
  }
  $("#logoutBtn")?.addEventListener("click", doLogout);
  $("#logoutBtn2")?.addEventListener("click", doLogout);

  // زر التنبيهات والإعدادات وفترة الرسم البياني
  $("#notifBtn")?.addEventListener("click", () => {
    const n = state.overview && state.overview.totals ? state.overview.totals.orders_30d : null;
    showToast(n === null || n === undefined ? "لا توجد تنبيهات حاليًا" : `لديك ${fmt(n)} طلبًا خلال آخر 30 يومًا`);
  });
  $("#settingsBtn")?.addEventListener("click", () => {
    $$(".nav-item").forEach((item) => item.classList.remove("active"));
    if (pageTitle) pageTitle.textContent = "إعدادات الحساب";
    if (crumbCurrent) crumbCurrent.textContent = "إعدادات الحساب";
    activateView("settings");
    closeSidebar();
  });
  $("#chartPeriod")?.addEventListener("change", renderChart);

  // تصدير تقرير CSV
  $("#exportCsv")?.addEventListener("click", () => {
    const daily = state.overview && Array.isArray(state.overview.daily) ? state.overview.daily.slice(-7) : [];
    if (!daily.length) { showToast("لا توجد بيانات للتصدير"); return; }
    const csv = "\uFEFFالتاريخ,المبيعات (ر.س),الطلبات,عملاء جدد\n" + daily.map((r) => `${r.date},${r.sales},${r.orders},${r.customers}`).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "alassli-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  });

  // تاريخ اليوم في العنوان
  const todayEl = $("#todayDate");
  if (todayEl) {
    try { todayEl.textContent = new Intl.DateTimeFormat("ar", { dateStyle: "full" }).format(new Date()); }
    catch (e) { todayEl.textContent = new Date().toISOString().slice(0, 10); }
  }

  // ---------- مكتبة الحزم ----------
  let packagesState = [];

  function renderPackages(packages) {
    packagesState = packages || [];
    const counters = $("#pkgCounters");
    const grid = $("#pkgGrid");
    const empty = $("#pkgEmpty");

    if (counters) {
      counters.innerHTML = packagesState.map((p) => `
        <div class="pkg-counter">
          <div class="pkg-counter-info">
            <span class="pkg-counter-icon">${safe(p.icon)}</span>
            <p class="pkg-counter-name">${safe(p.name)}</p>
            <p class="pkg-counter-num">مثبّت <b>${p.installed}</b> / ${p.total} عنصر</p>
          </div>
          <button data-install="${safe(p.key)}" ${p.installed >= p.total ? "disabled" : ""}>${p.installed >= p.total ? "مكتمل" : "تثبيت"}</button>
        </div>`).join("");
    }
    if (grid) {
      grid.innerHTML = packagesState.map((p) => `
        <article class="pkg-card">
          <div class="pkg-card-head">
            <span class="pkg-card-icon">${safe(p.icon)}</span>
            <div><h3>${safe(p.name)}</h3><span class="muted">${p.total} عنصر · ${p.installed} مثبّت</span></div>
          </div>
          <p>${safe(p.description)}</p>
          <div class="pkg-samples">${(p.samples || []).slice(0, 6).map((s) => `<span>${safe(s)}</span>`).join("")}</div>
          <div class="pkg-actions">
            <button class="primary-btn" data-install="${safe(p.key)}" ${p.installed >= p.total ? "disabled" : ""}><span>${p.installed >= p.total ? "مثبّتة بالكامل" : "تثبيت الحزمة"}</span></button>
            <a class="ghost-btn" href="/dashboard-api.php?action=package_download&key=${encodeURIComponent(p.key)}" download>تنزيل المكتبة</a>
          </div>
        </article>`).join("");
    }
    if (empty) empty.style.display = packagesState.length ? "none" : "";
  }

  async function installPackages(keys) {
    try {
      const res = await fetch("/dashboard-api.php?action=package_install", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      const d = json.data || {};
      renderPackages(d.packages || packagesState);
      showToast(`تم تثبيت ${d.installed || 0} عنصر${d.skipped ? ` وتجاوز ${d.skipped} مكرر` : ""}`);
      state.loaded.catalog = false;
      state.loaded.inventory = false;
      state.loaded.overview = false;
      state.overview = null;
      loadOverview();
      if (state.view === "catalog" || state.view === "inventory") {
        state.loaded[state.view] = false;
        ensureView(state.view);
      }
    } catch (e) {
      showToast("تعذر تثبيت الحزمة. حاول مجددًا.");
    }
  }

  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-install]");
    if (btn && !btn.disabled) installPackages([btn.dataset.install]);
  });

  $("#installAllBtn")?.addEventListener("click", () => {
    const keys = packagesState.filter((p) => p.installed < p.total).map((p) => p.key);
    if (!keys.length) { showToast("كل الحزم مثبّتة بالكامل"); return; }
    installPackages(keys);
  });

  loadOverview();
})();
