/* alassli — تفاعلات لوحة المتجر (مع الصلاحيات والأدوار) */
(function () {
  "use strict";

  const API_BASE = (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? `${window.location.origin}/api/v1`
    : "https://api.alassli.com/api/v1";
  const LOGIN_URL = "/store/login.html";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  let token = localStorage.getItem("access_token") || "";
  let currentUser = null;
  let organizations = [];
  let conversations = [];
  let tickets = [];
  let selectedConversationId = "";
  let selectedTicketId = "";
  let currentSection = "نظرة عامة";

  const toast = $("#toast");
  let toastTimer;

  // فحص المصادقة والصلاحية قبل تحميل لوحة التحكم
  function clearSession() {
    ["access_token", "refresh_token", "user_email", "user_name", "user_role"].forEach((key) => localStorage.removeItem(key));
    token = "";
  }

  function firstString(...values) {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }
    return "";
  }

  function messageOf(payload, fallback) {
    const value = payload && (payload.message || payload.error);
    if (typeof value === "string" && value.trim()) return value;
    if (value && typeof value === "object") return JSON.stringify(value);
    return fallback || "حدث خطأ غير متوقع.";
  }

  async function fetchJson(path, options = {}) {
    const { method = "GET", body, auth = true } = options;
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && token) headers["Authorization"] = `Bearer ${token}`;
    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
    } catch {
      throw new Error("تعذر الاتصال بالخادم، تحقق من اتصالك وحاول مرة أخرى.");
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* استجابة غير JSON */ }
    if (!response.ok) throw new Error(messageOf(payload, `فشل الطلب (${response.status})`));
    return payload && Object.prototype.hasOwnProperty.call(payload, "data") ? payload.data : payload;
  }

  function roleOf(roles, fallback) {
    const list = Array.isArray(roles) ? roles : [];
    for (const role of list) {
      const value = typeof role === "string" ? role : firstString(role && role.name, role && role.role, role && role.slug);
      if (["customer", "vendor", "developer"].includes(value)) return value;
    }
    return fallback || localStorage.getItem("user_role") || "customer";
  }

  function storeTokens(data) {
    if (data.access_token) {
      token = String(data.access_token);
      localStorage.setItem("access_token", token);
    }
    if (data.refresh_token) localStorage.setItem("refresh_token", String(data.refresh_token));
  }

  function applyIdentity(data) {
    storeTokens(data || {});
    const email = firstString(data && data.email, data && data.user && data.user.email, localStorage.getItem("user_email"));
    const profile = (data && data.profile) || {};
    const name = firstString(profile.full_name, profile.display_name, data && data.user && data.user.full_name, localStorage.getItem("user_name"), email);
    const role = roleOf(data && data.roles, data && data.user && data.user.role);
    currentUser = data || {};
    organizations = Array.isArray(data && data.organizations) ? data.organizations : [];
    localStorage.setItem("user_email", email);
    localStorage.setItem("user_name", name);
    localStorage.setItem("user_role", role);
    renderIdentity(name, email);
    fillOrganizations();
  }

  async function authenticate() {
    if (!token) {
      window.location.href = LOGIN_URL;
      return false;
    }
    try {
      applyIdentity(await fetchJson("/auth/me"));
      return true;
    } catch {
      const refresh = localStorage.getItem("refresh_token") || "";
      if (!refresh) {
        clearSession();
        window.location.href = LOGIN_URL;
        return false;
      }
      try {
        const fresh = await fetchJson("/auth/refresh", {
          method: "POST",
          body: { refresh_token: refresh },
          auth: false
        });
        if (!fresh || !fresh.access_token) throw new Error("انتهت صلاحية الجلسة.");
        storeTokens(fresh);
        applyIdentity(await fetchJson("/auth/me"));
        return true;
      } catch {
        clearSession();
        window.location.href = LOGIN_URL;
        return false;
      }
    }
  }

  function renderIdentity(name, email) {
    const avatar = $("#userAvatar");
    const display = $("#userDisplay");
    const mail = $("#userEmail");
    const label = name || email || "—";
    if (avatar) avatar.textContent = label.trim().charAt(0) || "—";
    if (display) display.textContent = label;
    if (mail) mail.textContent = email || "—";
  }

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

  const pageTitle = $("#pageTitle");
  const crumbCurrent = $("#crumbCurrent");

  const SECTION_IDS = {
    "نظرة عامة": "section-overview",
    "الفواتير": "section-invoices",
    "العملاء": "section-customers",
    "الدعم": "section-support"
  };

  function setSection(section, options = {}) {
    currentSection = section || "نظرة عامة";
    $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.section === currentSection));
    $$(".dashboard-section").forEach((el) => { el.hidden = true; });
    const id = SECTION_IDS[currentSection] || "section-generic";
    const target = document.getElementById(id);
    if (target) target.hidden = false;
    if (pageTitle) pageTitle.textContent = currentSection;
    if (crumbCurrent) crumbCurrent.textContent = currentSection;
    if (id === "section-generic") {
      const genericTitle = $("#genericTitle");
      const genericMessage = $("#genericMessage");
      if (genericTitle) genericTitle.textContent = currentSection;
      if (genericMessage) {
        if (currentSection === "المنتجات" || currentSection === "الكتالوج") {
          genericMessage.innerHTML = 'يمكنك استعراض الكتالوج المنشور مباشرة في المتجر العام. <a class="text-btn" href="/shop/" target="_blank" rel="noopener">فتح المتجر العام</a>';
        } else {
          genericMessage.textContent = "هذا القسم غير متاح حالياً.";
        }
      }
    }
    if (!options.silent) showToast(`تم فتح قسم «${currentSection}»`);
    closeSidebar();
    if (!options.silent) {
      if (id === "section-invoices") loadInvoices();
      if (id === "section-customers") loadCustomers();
      if (id === "section-support") loadTickets();
    }
  }

  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => setSection(button.dataset.section));
  });
  $$("[data-open-section]").forEach((button) => {
    button.addEventListener("click", () => setSection(button.dataset.openSection));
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

  // ---------- أدوات العرض ----------
  const fmt = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
  const safe = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const STATUS_LABELS = {
    draft: "مسودة", open: "مستحقة", paid: "مدفوعة", void: "ملغاة", uncollectible: "غير محصّلة",
    overdue: "متأخرة", pending: "قيد الانتظار", progress: "قيد التنفيذ", in_progress: "قيد التنفيذ",
    resolved: "تم الحل", closed: "مغلقة", low: "منخفضة", normal: "متوسطة", medium: "متوسطة", high: "عالية", urgent: "عاجلة",
    customer: "عميل", vendor: "تاجر", developer: "مطوّر", owner: "مالك", manager: "مدير", member: "عضو"
  };
  function statusLabel(value) {
    const raw = String(value ?? "").trim();
    if (!raw) return "—";
    return STATUS_LABELS[raw.toLowerCase()] || safe(raw);
  }

  function sar(minor) {
    const value = Number(minor);
    return Number.isFinite(value) ? `${fmt(value / 100)} ر.س` : "—";
  }

  function formatDate(value) {
    if (value === null || value === undefined || value === "") return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return safe(value);
    try {
      return new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }).format(date);
    } catch {
      return safe(value);
    }
  }

  function setState(id, message, kind = "empty") {
    const el = $(id);
    if (!el) return;
    el.textContent = message || "";
    el.className = `workspace-state ${kind}`;
    el.hidden = !message;
  }

  function fieldError(id, message) {
    const input = $(id);
    const error = $(`${id}Error`);
    if (error) error.textContent = message || "";
    if (input) input.closest(".field")?.classList.toggle("invalid", Boolean(message));
    return !message;
  }

  function inlineAlert(id, message, ok = false) {
    const box = $(id);
    if (!box) return;
    box.textContent = message || "";
    box.classList.toggle("ok", ok);
    box.hidden = !message;
  }

  // ---------- بيانات لوحة التشغيل من API ----------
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

  function renderCatalogCards(items) {
    const grid = $("#productGrid");
    const empty = $("#catalogEmpty");
    if (!grid) return;
    const glyph = { digital: "◫", service: "</>", project: "▰" };
    const art = { digital: "art-dashboard", service: "art-code", project: "art-project" };
    const label = { digital: "منتج رقمي", service: "خدمة تقنية", project: "مشروع مخصص" };
    grid.innerHTML = (items || []).map((it) => {
      const t = it.type === "service" ? "service" : (it.type === "project" ? "project" : "digital");
      const price = Number(it.price_minor);
      const priceStr = Number.isFinite(price) ? sar(price) : "—";
      const category = safe((it.metadata && it.metadata.category) || label[t]);
      return `<a class="product-card" href="/shop/" target="_blank" rel="noopener" data-type="${t}" data-name="${safe(it.title || "")}">
        <span class="tag tag-cyan">${safe(label[t])}</span>
        <div class="product-art ${art[t]}"><span class="art-glyph">${glyph[t]}</span></div>
        <div class="product-info"><h3>${safe(it.title || "منتج بدون عنوان")}</h3>
        <div class="product-meta"><strong>${priceStr}</strong><span>${category}</span></div></div>
      </a>`;
    }).join("");
    if (empty) empty.hidden = Boolean(items && items.length);
  }

  async function loadDashboardData() {
    const [mRes, kRes, pRes, sRes] = await Promise.allSettled([
      fetchJson("/dashboard/metrics"),
      fetchJson("/dashboard/market"),
      fetchJson("/catalog/products?limit=12", { auth: false }),
      fetchJson("/catalog/services?limit=12", { auth: false })
    ]);
    const metrics = mRes.status === "fulfilled" && Array.isArray(mRes.value && mRes.value.metrics)
      ? mRes.value.metrics : [];
    const market = kRes.status === "fulfilled" && kRes.value ? kRes.value : EMPTY_MARKET;
    const products = pRes.status === "fulfilled" && Array.isArray(pRes.value)
      ? pRes.value.map((item) => ({ ...item, type: "digital" })) : [];
    const services = sRes.status === "fulfilled" && Array.isArray(sRes.value)
      ? sRes.value.map((item) => ({ ...item, type: "service" })) : [];
    renderMetrics(metrics);
    renderMarket(market || EMPTY_MARKET);
    renderCatalogCards([...products, ...services]);
  }

  // ---------- الفواتير ----------
  function fillOrganizations() {
    const select = $("#invoiceOrg");
    if (!select) return;
    organizations = Array.isArray(currentUser && currentUser.organizations) ? currentUser.organizations : [];
    select.innerHTML = '<option value="">بدون مؤسسة</option>' + organizations.map((org) => {
      const id = firstString(org && org.id, org && org.organization_id);
      const name = firstString(org && org.name, org && org.organization_name, org && org.display_name, id);
      return `<option value="${safe(id)}">${safe(name || "—")}</option>`;
    }).join("");
  }

  function addInvoiceItemRow() {
    const container = $("#invoiceItems");
    if (!container) return;
    const row = document.createElement("div");
    row.className = "invoice-item-form-row";
    row.innerHTML = `
      <div class="field"><label>الوصف</label><input class="item-desc" type="text" placeholder="وصف العنصر" /></div>
      <div class="field"><label>الكمية</label><input class="item-qty" type="number" min="1" step="1" value="1" /></div>
      <div class="field"><label>سعر الوحدة (ر.س)</label><input class="item-price" type="number" min="0" step="0.01" placeholder="0.00" /></div>
      <div class="field"><label>الضريبة %</label><input class="item-tax" type="number" min="0" max="100" step="0.01" value="0" /></div>
      <button type="button" class="icon-btn remove-item" aria-label="إزالة العنصر" title="إزالة العنصر"><svg><use href="#i-close"/></svg></button>`;
    container.appendChild(row);
  }

  function toggleInvoiceForm(show) {
    const panel = $("#invoiceFormPanel");
    if (!panel) return;
    panel.hidden = !show;
    if (show && !$("#invoiceItems")?.children.length) addInvoiceItemRow();
  }

  async function loadInvoices() {
    setState("#invoicesState", "جارٍ تحميل الفواتير...", "loading");
    const list = $("#invoicesList");
    if (list) list.innerHTML = "";
    try {
      const data = await fetchJson("/invoices?limit=100&offset=0");
      const rows = Array.isArray(data) ? data : (data && Array.isArray(data.invoices) ? data.invoices : []);
      if (!rows.length) {
        setState("#invoicesState", "لا توجد فواتير حتى الآن.", "empty");
        return;
      }
      setState("#invoicesState", "");
      list.innerHTML = rows.map((invoice) => {
        const items = Array.isArray(invoice.items) ? invoice.items : [];
        const itemsHtml = items.length
          ? items.map((item) => `
            <div class="invoice-item-row">
              <span>${safe(firstString(item.description_ar, item.description) || "—")}</span>
              <span>${fmt(Number(item.quantity) || 0)} × ${sar(item.unit_amount_minor)}</span>
              <b>${sar(item.total_amount_minor)}</b>
            </div>`).join("")
          : '<p class="empty-note">لا توجد عناصر لهذه الفاتورة.</p>';
        return `<article class="invoice-card">
          <div class="invoice-card-head">
            <div><strong>#${safe(firstString(invoice.number, invoice.id) || "—")}</strong><span class="muted">${formatDate(invoice.issued_at)}</span></div>
            <span class="status-tag">${statusLabel(invoice.status)}</span>
          </div>
          <div class="invoice-summary">
            <span>الإجمالي <b>${sar(invoice.total_minor)}</b></span>
            <span>المستحق <b>${sar(invoice.amount_due_minor)}</b></span>
            <span>الاستحقاق <b>${formatDate(invoice.due_at)}</b></span>
            <span class="muted">${safe(invoice.currency || "SAR")}</span>
          </div>
          <div class="invoice-items-view">${itemsHtml}</div>
        </article>`;
      }).join("");
    } catch (error) {
      setState("#invoicesState", `تعذّر تحميل الفواتير: ${error.message}`, "error");
    }
  }

  $("#toggleInvoiceForm")?.addEventListener("click", () => toggleInvoiceForm($("#invoiceFormPanel")?.hidden));
  $("#cancelInvoiceForm")?.addEventListener("click", () => toggleInvoiceForm(false));
  $("#addInvoiceItem")?.addEventListener("click", addInvoiceItemRow);
  $("#invoiceItems")?.addEventListener("click", (event) => {
    const remove = event.target.closest(".remove-item");
    if (!remove) return;
    const row = remove.closest(".invoice-item-form-row");
    if (row) row.remove();
  });

  $("#invoiceForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    inlineAlert("#invoiceFeedback", "");
    inlineAlert("#invoiceItemsError", "");
    ["#invoiceOrg", "#invoiceCustomerEmail", "#invoiceDueDays"].forEach((id) => fieldError(id, ""));

    const email = $("#invoiceCustomerEmail")?.value.trim() || "";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      fieldError("#invoiceCustomerEmail", "صيغة البريد الإلكتروني غير صحيحة.");
      return;
    }
    const dueRaw = $("#invoiceDueDays")?.value.trim() || "";
    if (dueRaw && (!Number.isInteger(Number(dueRaw)) || Number(dueRaw) < 1 || Number(dueRaw) > 365)) {
      fieldError("#invoiceDueDays", "أدخل عدداً صحيحاً بين 1 و 365.");
      return;
    }

    const items = [];
    for (const row of $$(".invoice-item-form-row")) {
      const description = $(".item-desc", row)?.value.trim() || "";
      const qtyRaw = $(".item-qty", row)?.value.trim() || "";
      const priceRaw = $(".item-price", row)?.value.trim() || "";
      const taxRaw = $(".item-tax", row)?.value.trim() || "0";
      if (!description && !qtyRaw && !priceRaw) continue;
      const quantity = Number(qtyRaw);
      const price = Number(priceRaw);
      const taxPct = Number(taxRaw);
      if (!description || !Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0 || !Number.isFinite(taxPct) || taxPct < 0 || taxPct > 100) {
        inlineAlert("#invoiceItemsError", "أدخل وصفاً وكمية وسعراً وضريبة صحيحة لكل عنصر (الضريبة بين 0 و 100).");
        return;
      }
      items.push({ description, quantity, unit_amount_minor: Math.round(price * 100), tax_bps: Math.round(taxPct * 100) });
    }
    if (!items.length) {
      inlineAlert("#invoiceItemsError", "أضف عنصراً واحداً على الأقل.");
      return;
    }

    const body = { items };
    const org = $("#invoiceOrg")?.value || "";
    const name = $("#invoiceCustomerName")?.value.trim() || "";
    const notes = $("#invoiceNotes")?.value.trim() || "";
    if (org) body.organization_id = org;
    if (name) body.customer_name = name;
    if (email) body.customer_email = email;
    if (dueRaw !== "") body.due_days = Number(dueRaw);
    if (notes) body.notes = notes;

    const button = $("#invoiceForm button[type=submit]");
    if (button) button.disabled = true;
    try {
      await fetchJson("/invoices", { method: "POST", body });
      $("#invoiceForm").reset();
      const container = $("#invoiceItems");
      if (container) container.innerHTML = "";
      addInvoiceItemRow();
      toggleInvoiceForm(false);
      showToast("تم إنشاء الفاتورة.");
      loadInvoices();
    } catch (error) {
      inlineAlert("#invoiceFeedback", error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  // ---------- العملاء والمحادثات ----------
  function renderContacts(contacts) {
    const list = $("#contactsList");
    const select = $("#chatContactSelect");
    if (list) list.innerHTML = contacts.map((contact) => {
      const id = firstString(contact.user_id, contact.id);
      const name = firstString(contact.display_name, contact.email, id);
      return `<button type="button" class="contact-row" data-contact-id="${safe(id)}" data-contact-name="${safe(name)}">
        <span class="avatar-sm">${safe(name.charAt(0) || "—")}</span>
        <span class="contact-meta"><b>${safe(name || "—")}</b><small>${safe(contact.email || "")}</small></span>
        ${contact.role ? `<span class="tag-soft">${statusLabel(contact.role)}</span>` : ""}
      </button>`;
    }).join("");
    if (select) select.innerHTML = '<option value="">اختر جهة اتصال</option>' + contacts.map((contact) => {
      const id = firstString(contact.user_id, contact.id);
      const name = firstString(contact.display_name, contact.email, id);
      return `<option value="${safe(id)}">${safe(name || "—")}</option>`;
    }).join("");
  }

  function renderConversations() {
    const list = $("#conversationsList");
    if (!list) return;
    list.innerHTML = conversations.map((conversation) => {
      const id = firstString(conversation.id);
      const participants = Array.isArray(conversation.participants) ? conversation.participants : [];
      const names = participants.map((p) => firstString(p.display_name)).filter(Boolean).join("، ");
      const last = conversation.last_message || null;
      const preview = firstString(last && last.body) || "لا توجد رسائل بعد";
      return `<button type="button" class="conversation-row ${id === selectedConversationId ? "active" : ""}" data-conversation-id="${safe(id)}">
        <span class="conv-main"><b>${safe(names || "محادثة")}</b><small>${safe(preview)}</small></span>
        <span class="conv-meta"><time>${formatDate(last && last.created_at ? last.created_at : conversation.created_at)}</time><span class="status-tag">${statusLabel(conversation.status)}</span></span>
      </button>`;
    }).join("");
  }

  async function loadContacts() {
    setState("#contactsState", "جارٍ تحميل جهات الاتصال...", "loading");
    try {
      const data = await fetchJson("/contacts");
      const contacts = Array.isArray(data) ? data : (data && Array.isArray(data.contacts) ? data.contacts : []);
      if (!contacts.length) setState("#contactsState", "لا توجد جهات اتصال متاحة.", "empty");
      else setState("#contactsState", "");
      renderContacts(contacts);
    } catch (error) {
      setState("#contactsState", `تعذّر تحميل جهات الاتصال: ${error.message}`, "error");
      renderContacts([]);
    }
  }

  async function loadConversations() {
    setState("#conversationsState", "جارٍ تحميل المحادثات...", "loading");
    try {
      const data = await fetchJson("/conversations");
      conversations = Array.isArray(data) ? data : (data && Array.isArray(data.conversations) ? data.conversations : []);
      if (!conversations.length) setState("#conversationsState", "لا توجد محادثات حتى الآن.", "empty");
      else setState("#conversationsState", "");
      renderConversations();
    } catch (error) {
      setState("#conversationsState", `تعذّر تحميل المحادثات: ${error.message}`, "error");
      conversations = [];
      renderConversations();
    }
  }

  function loadCustomers() {
    loadContacts();
    loadConversations();
  }

  function conversationTitle(id) {
    const found = conversations.find((item) => firstString(item.id) === id);
    if (!found) return "المحادثة";
    const participants = Array.isArray(found.participants) ? found.participants : [];
    const names = participants.map((p) => firstString(p.display_name)).filter(Boolean).join("، ");
    return names || "محادثة";
  }

  async function openConversation(id) {
    if (!id) return;
    selectedConversationId = id;
    renderConversations();
    const title = $("#chatTitle");
    if (title) title.textContent = conversationTitle(id);
    setState("#chatState", "جارٍ تحميل الرسائل...", "loading");
    try {
      const data = await fetchJson(`/conversations/${encodeURIComponent(id)}/messages`);
      const messages = Array.isArray(data) ? data : (data && Array.isArray(data.messages) ? data.messages : []);
      const me = String((currentUser && currentUser.id) || "");
      const thread = $("#chatMessages");
      if (thread) thread.innerHTML = messages.map((message) => {
        const mine = me && String(message.sender_id) === me;
        return `<div class="bubble-row ${mine ? "mine" : ""}"><div class="bubble"><p>${safe(message.body)}</p><time>${formatDate(message.created_at)}</time></div></div>`;
      }).join("");
      if (!messages.length) setState("#chatState", "لا توجد رسائل في هذه المحادثة.", "empty");
      else setState("#chatState", "");
      const replyForm = $("#replyForm");
      if (replyForm) replyForm.hidden = false;
    } catch (error) {
      setState("#chatState", `تعذّر تحميل الرسائل: ${error.message}`, "error");
      const thread = $("#chatMessages");
      if (thread) thread.innerHTML = "";
      const replyForm = $("#replyForm");
      if (replyForm) replyForm.hidden = true;
    }
  }

  $("#contactsList")?.addEventListener("click", (event) => {
    const row = event.target.closest(".contact-row");
    if (!row) return;
    const select = $("#chatContactSelect");
    if (select) select.value = row.dataset.contactId || "";
    $("#newConversationBody")?.focus();
    showToast(`تم اختيار ${row.dataset.contactName || "جهة الاتصال"}`);
  });

  $("#conversationsList")?.addEventListener("click", (event) => {
    const row = event.target.closest(".conversation-row");
    if (row) openConversation(row.dataset.conversationId);
  });

  $("#newConversationForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    inlineAlert("#newConversationFeedback", "");
    const participant = $("#chatContactSelect")?.value || "";
    const body = $("#newConversationBody")?.value.trim() || "";
    if (!participant) { inlineAlert("#newConversationFeedback", "اختر جهة اتصال أولاً."); return; }
    if (!body) { inlineAlert("#newConversationFeedback", "اكتب رسالة أولاً."); return; }
    const button = $("#newConversationForm button[type=submit]");
    if (button) button.disabled = true;
    try {
      const data = await fetchJson("/conversations", { method: "POST", body: { participant_user_id: participant, body } });
      $("#newConversationBody").value = "";
      showToast("تم إرسال الرسالة.");
      await loadConversations();
      const id = firstString(data && data.conversation && data.conversation.id);
      if (id) openConversation(id);
    } catch (error) {
      inlineAlert("#newConversationFeedback", error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  $("#replyForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    inlineAlert("#replyFeedback", "");
    const body = $("#replyBody")?.value.trim() || "";
    if (!selectedConversationId) { inlineAlert("#replyFeedback", "اختر محادثة أولاً."); return; }
    if (!body) { inlineAlert("#replyFeedback", "اكتب رداً أولاً."); return; }
    const button = $("#replyForm button[type=submit]");
    if (button) button.disabled = true;
    try {
      await fetchJson(`/conversations/${encodeURIComponent(selectedConversationId)}/messages`, { method: "POST", body: { body } });
      $("#replyBody").value = "";
      showToast("تم إرسال الرد.");
      await openConversation(selectedConversationId);
      loadConversations();
    } catch (error) {
      inlineAlert("#replyFeedback", error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  // ---------- الدعم ----------
  function renderTickets() {
    const list = $("#ticketsList");
    if (!list) return;
    list.innerHTML = tickets.map((ticket) => {
      const id = firstString(ticket.id);
      return `<button type="button" class="ticket-row ${id === selectedTicketId ? "active" : ""}" data-ticket-id="${safe(id)}">
        <span class="ticket-main"><b>${safe(firstString(ticket.subject) || "—")}</b><small>${safe(firstString(ticket.body) || "")}</small></span>
        <span class="ticket-meta"><span class="status-tag">${statusLabel(ticket.status)}</span><span class="tag-soft">${statusLabel(ticket.priority)}</span><time>${formatDate(ticket.created_at)}</time></span>
      </button>`;
    }).join("");
  }

  async function loadTickets() {
    setState("#ticketsState", "جارٍ تحميل التذاكر...", "loading");
    try {
      const data = await fetchJson("/support/tickets");
      tickets = Array.isArray(data) ? data : (data && Array.isArray(data.tickets) ? data.tickets : []);
      if (!tickets.length) setState("#ticketsState", "لا توجد تذاكر حتى الآن.", "empty");
      else setState("#ticketsState", "");
      renderTickets();
    } catch (error) {
      setState("#ticketsState", `تعذّر تحميل التذاكر: ${error.message}`, "error");
      tickets = [];
      renderTickets();
    }
  }

  async function openTicket(id) {
    if (!id) return;
    selectedTicketId = id;
    renderTickets();
    setState("#ticketDetailState", "جارٍ تحميل التفاصيل...", "loading");
    const detail = $("#ticketDetail");
    try {
      const data = await fetchJson(`/support/tickets/${encodeURIComponent(id)}`);
      const ticket = data && typeof data === "object" ? data : {};
      if (detail) detail.innerHTML = `
        <dl class="detail-list">
          <div><dt>العنوان</dt><dd>${safe(firstString(ticket.subject) || "—")}</dd></div>
          <div><dt>الوصف</dt><dd class="pre-line">${safe(firstString(ticket.body) || "—")}</dd></div>
          <div><dt>الحالة</dt><dd>${statusLabel(ticket.status)}</dd></div>
          <div><dt>الأولوية</dt><dd>${statusLabel(ticket.priority)}</dd></div>
          <div><dt>تاريخ الإنشاء</dt><dd>${formatDate(ticket.created_at)}</dd></div>
          <div><dt>آخر تحديث</dt><dd>${formatDate(ticket.updated_at)}</dd></div>
        </dl>`;
      setState("#ticketDetailState", "");
    } catch (error) {
      if (detail) detail.innerHTML = "";
      setState("#ticketDetailState", `تعذّر تحميل التفاصيل: ${error.message}`, "error");
    }
  }

  function toggleTicketForm(show) {
    const panel = $("#ticketFormPanel");
    if (panel) panel.hidden = !show;
  }

  $("#toggleTicketForm")?.addEventListener("click", () => toggleTicketForm($("#ticketFormPanel")?.hidden));
  $("#cancelTicketForm")?.addEventListener("click", () => toggleTicketForm(false));
  $("#ticketsList")?.addEventListener("click", (event) => {
    const row = event.target.closest(".ticket-row");
    if (row) openTicket(row.dataset.ticketId);
  });

  $("#ticketForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    fieldError("#ticketSubject", "");
    fieldError("#ticketBody", "");
    inlineAlert("#ticketFeedback", "");
    const subject = $("#ticketSubject")?.value.trim() || "";
    const body = $("#ticketBody")?.value.trim() || "";
    let valid = true;
    valid = fieldError("#ticketSubject", !subject ? "أدخل عنوان التذكرة." : "") && valid;
    valid = fieldError("#ticketBody", !body ? "أدخل وصف التذكرة." : "") && valid;
    if (!valid) return;
    const payload = { subject, body, priority: $("#ticketPriority")?.value || "normal" };
    const button = $("#ticketForm button[type=submit]");
    if (button) button.disabled = true;
    try {
      const data = await fetchJson("/support/tickets", { method: "POST", body: payload });
      $("#ticketForm").reset();
      toggleTicketForm(false);
      showToast("تم إرسال التذكرة.");
      await loadTickets();
      const id = firstString(data && data.id);
      if (id) openTicket(id);
    } catch (error) {
      inlineAlert("#ticketFeedback", error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  // ---------- تسجيل الخروج ----------
  $("#logoutBtn")?.addEventListener("click", async () => {
    try { await fetchJson("/auth/logout", { method: "POST" }); } catch { /* الخروج محلياً حتى لو تعذّر الطلب */ }
    clearSession();
    window.location.href = LOGIN_URL;
  });

  // ---------- تغيير كلمة المرور ----------
  const cpModal = $("#changePasswordModal");
  const cpForm = $("#changePasswordForm");
  function openChangePassword() {
    if (!cpModal) return;
    cpForm?.reset();
    inlineAlert("#cpFeedback", "");
    cpModal.hidden = false;
    $("#cpCurrent")?.focus();
  }
  function closeChangePassword() {
    if (cpModal) cpModal.hidden = true;
  }
  $("#changePasswordBtn")?.addEventListener("click", openChangePassword);
  $("#closeChangePassword")?.addEventListener("click", closeChangePassword);
  cpModal?.addEventListener("click", (event) => { if (event.target === cpModal) closeChangePassword(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && cpModal && !cpModal.hidden) closeChangePassword();
  });

  cpForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    inlineAlert("#cpFeedback", "");
    const current = $("#cpCurrent")?.value || "";
    const next = $("#cpNew")?.value || "";
    const confirm = $("#cpConfirm")?.value || "";
    if (!current) { inlineAlert("#cpFeedback", "أدخل كلمة المرور الحالية."); return; }
    if (next.length < 8) { inlineAlert("#cpFeedback", "كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل."); return; }
    if (next !== confirm) { inlineAlert("#cpFeedback", "كلمتا المرور الجديدة غير متطابقتين."); return; }
    if (next === current) { inlineAlert("#cpFeedback", "كلمة المرور الجديدة يجب أن تختلف عن الحالية."); return; }
    const button = $("#cpSubmit");
    if (button) button.disabled = true;
    try {
      await fetchJson("/auth/change-password", { method: "POST", body: { current_password: current, new_password: next } });
      closeChangePassword();
      showToast("تم تغيير كلمة المرور بنجاح.");
    } catch (error) {
      inlineAlert("#cpFeedback", error.message || "تعذر تغيير كلمة المرور.");
    } finally {
      if (button) button.disabled = false;
    }
  });

  // التحميل الأول بعد التحقق من الجلسة
  authenticate().then((ok) => {
    if (!ok) return;
    setSection(currentSection, { silent: true });
    loadDashboardData();
  });
})();
