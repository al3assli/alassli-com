/* alassli — تفاعلات لوحة المتجر (مع الصلاحيات والأدوار) */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const AUTH_TOKEN = localStorage.getItem("access_token") || "";
  const USER_ROLE = localStorage.getItem("user_role") || "customer";

  const toast = $("#toast");
  let toastTimer;

  // فحص المصادقة والصلاحية قبل تحميل لوحة التحكم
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
      if (user.role === "customer") {
        // العملاء لا يمكنهم دخول لوحة التحكم الخاصة بالتجار
        const adminSections = document.querySelectorAll("[data-role=vendor-only]");
        adminSections.forEach(el => el.style.display = "none");
      }
    } catch {
      window.location.href = "/login.html";
    }
  }

  checkAuth();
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
      showToast(`تم فتح قسم «${section}»`);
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
      showToast(`تم عرض مؤشر «${button.textContent}»`);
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
  if (newProduct) newProduct.addEventListener("click", () => showToast("سيتم فتح نموذج إنشاء منتج جديد"));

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

  async function loadDashboardData() {
    const headers = AUTH_TOKEN ? { "Authorization": `Bearer ${AUTH_TOKEN}` } : {};
    const [mRes, kRes] = await Promise.allSettled([
      fetch(`${API_BASE}/dashboard/metrics`, { headers }),
      fetch(`${API_BASE}/dashboard/market`, { headers })
    ]);
    const metrics = mRes.status === "fulfilled" && mRes.value.ok
      ? (await mRes.value.json()).data?.metrics : [];
    const market = kRes.status === "fulfilled" && kRes.value.ok
      ? (await kRes.value.json()).data : EMPTY_MARKET;
    renderMetrics(Array.isArray(metrics) ? metrics : []);
    renderMarket(market || EMPTY_MARKET);
  }

  loadDashboardData();
})();
