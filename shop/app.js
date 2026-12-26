/* alassli — تفاعلات المتجر العام */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const money = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n) + " ر.س";
  const priceText = (v) => (v === null || v === undefined || !Number.isFinite(v)) ? "—" : money(v);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const ART = ["art-a", "art-b", "art-c", "art-d", "art-e", "art-f"];
  const GLYPH = { digital: "◫", service: "</>", project: "▰" };
  const TYPE_LABEL = { digital: "منتج رقمي", service: "خدمة تقنية", project: "مشروع مخصص" };

  let products = [];
  const state = { type: "all", category: "الكل", search: "", sort: "featured", maxPrice: 5000, ratingMin: false };
  let cart = [];

  const grid = $("#productGrid");
  const resultCount = $("#resultCount");
  const emptyState = $("#emptyState");
  const toast = $("#toast");
  let toastTimer;

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }

  function normalize(item, index, type) {
    const priceRaw = Number(item.price_minor);
    const price = Number.isFinite(priceRaw) ? Math.round(priceRaw / 100) : null;
    const meta = item.metadata || {};
    return {
      id: item.id,
      title: item.title || "منتج بدون عنوان",
      type,
      category: meta.category || (type === "service" ? "خدمات تقنية" : "منتجات رقمية"),
      price,
      rating: meta.rating !== undefined ? Number(meta.rating) : null,
      sales: meta.sales !== undefined ? Number(meta.sales) : null,
      badge: type === "service" ? "خدمة" : "منتج رقمي",
      glyph: GLYPH[type],
      art: ART[index % ART.length],
      summary: item.summary || "",
      desc: item.description || item.summary || ""
    };
  }

  async function loadCatalog() {
    const base = (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname === "api.alassli.com")
      ? window.location.origin
      : "https://api.alassli.com";
    try {
      const [pRes, sRes] = await Promise.all([
        fetch(`${base}/api/v1/catalog/products?limit=100`),
        fetch(`${base}/api/v1/catalog/services?limit=100`)
      ]);
      const pJson = pRes.ok ? await pRes.json() : { data: [] };
      const sJson = sRes.ok ? await sRes.json() : { data: [] };
      const pData = Array.isArray(pJson.data) ? pJson.data : [];
      const sData = Array.isArray(sJson.data) ? sJson.data : [];

      products = [
        ...pData.map((item, i) => normalize(item, i, "digital")),
        ...sData.map((item, i) => normalize(item, i + 2, "service"))
      ];
    } catch {
      products = [];
    }
    buildCategoryChips();
    render();
  }

  function buildCategoryChips() {
    const categories = ["الكل", ...new Set(products.map((p) => p.category))];
    $("#categoryChips").innerHTML = categories
      .map((c) => `<button class="chip${c === state.category ? " active" : ""}" data-category="${esc(c)}">${esc(c)}</button>`)
      .join("");
  }

  function visibleProducts() {
    const q = state.search.trim().toLocaleLowerCase("ar");
    let list = products.filter((p) => {
      if (state.type !== "all" && p.type !== state.type) return false;
      if (state.category !== "الكل" && p.category !== state.category) return false;
      if (p.price > state.maxPrice) return false;
      if (state.ratingMin && p.rating < 4.5) return false;
      if (q && !(p.title + " " + p.summary + " " + p.category).toLocaleLowerCase("ar").includes(q)) return false;
      return true;
    });
    if (state.sort === "price-asc") list = list.slice().sort((a, b) => a.price - b.price);
    if (state.sort === "price-desc") list = list.slice().sort((a, b) => b.price - a.price);
    if (state.sort === "rating") list = list.slice().sort((a, b) => b.rating - a.rating);
    return list;
  }

  function render() {
    const list = visibleProducts();
    resultCount.textContent = `عرض ${list.length} من ${products.length} نتيجة`;
    emptyState.hidden = list.length !== 0;
    grid.innerHTML = list.map((p) => `
      <article class="product-card" data-id="${esc(p.id)}">
        <div class="pc-art ${esc(p.art)}">
          ${p.badge ? `<span class="pc-badge">${esc(p.badge)}</span>` : ""}
          <span class="glyph">${esc(p.glyph)}</span>
          <button class="pc-quick" data-quick="${esc(p.id)}" aria-label="عرض تفاصيل ${esc(p.title)}"><svg><use href="#i-eye"/></svg></button>
        </div>
        <div class="pc-body">
          <span class="pc-cat">${esc(p.category)}</span>
          <h3>${esc(p.title)}</h3>
          <p class="pc-summary">${esc(p.summary)}</p>
          <span class="pc-rating"><svg><use href="#i-star"/></svg><b>${p.rating === null || !Number.isFinite(p.rating) ? "—" : p.rating.toFixed(1)}</b>${p.sales === null || !Number.isFinite(p.sales) ? "" : ` · ${p.sales} عملية`}</span>
          <div class="pc-foot">
            <span class="pc-price">${p.price === null || !Number.isFinite(p.price) ? "—" : money(p.price)}</span>
            <button class="pc-add${isInCart(p.id) ? " added" : ""}" data-add="${esc(p.id)}" aria-label="أضف ${esc(p.title)} إلى السلة"><svg><use href="#i-${isInCart(p.id) ? "check" : "plus"}"/></svg></button>
          </div>
        </div>
      </article>`).join("");
  }

  function isInCart(id) { return cart.some((line) => line.item.id === id); }
  function find(id) { return products.find((p) => p.id === id); }

  // الفلاتر
  $$(".type-filter").forEach((btn) => btn.addEventListener("click", () => {
    $$(".type-filter").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.type = btn.dataset.type;
    render();
  }));

  $("#categoryChips").addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if (!btn) return;
    $$(".chip").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.category = btn.dataset.category;
    render();
  });

  $("#catalogSearch").addEventListener("input", (e) => { state.search = e.target.value; render(); });
  $("#sortSelect").addEventListener("change", (e) => { state.sort = e.target.value; render(); });
  $("#priceRange").addEventListener("input", (e) => {
    state.maxPrice = Number(e.target.value);
    $("#priceLabel").textContent = money(state.maxPrice);
    render();
  });
  $("#ratingFilter").addEventListener("change", (e) => { state.ratingMin = e.target.checked; render(); });

  function resetFilters() {
    state.type = "all"; state.category = "الكل"; state.search = ""; state.sort = "featured"; state.maxPrice = 5000; state.ratingMin = false;
    $$(".type-filter").forEach((b) => b.classList.toggle("active", b.dataset.type === "all"));
    $$(".chip").forEach((b) => b.classList.toggle("active", b.dataset.category === "الكل"));
    $("#catalogSearch").value = "";
    $("#sortSelect").value = "featured";
    $("#priceRange").value = 5000;
    $("#priceLabel").textContent = money(5000);
    $("#ratingFilter").checked = false;
    render();
  }
  $("#resetFilters").addEventListener("click", resetFilters);
  $("#emptyReset").addEventListener("click", resetFilters);

  // السلة
  function updateCart() {
    const count = cart.reduce((n, l) => n + l.qty, 0);
    $("#cartCount").textContent = count;
    const unknownPrice = cart.some((l) => !Number.isFinite(l.item.price));
    const total = cart.reduce((n, l) => n + (Number.isFinite(l.item.price) ? l.qty * l.item.price : 0), 0);
    $("#cartTotal").textContent = unknownPrice ? "—" : money(total);
    const box = $("#cartItems");
    if (!cart.length) {
      box.innerHTML = '<div class="cart-empty"><span>◌</span><p>سلتك فارغة حاليًا.<br/>أضف منتجًا لتبدأ الطلب.</p></div>';
      return;
    }
    box.innerHTML = cart.map((l) => `
      <div class="cart-line">
        <span class="cart-line-art ${esc(l.item.art)}">${esc(l.item.glyph)}</span>
        <div class="cart-line-info">
          <b>${esc(l.item.title)}</b>
          <span>${priceText(l.item.price)}</span>
          <div class="qty">
            <button data-dec="${esc(l.item.id)}" aria-label="تقليل الكمية"><svg><use href="#i-minus"/></svg></button>
            <b>${l.qty}</b>
            <button data-inc="${esc(l.item.id)}" aria-label="زيادة الكمية"><svg><use href="#i-plus"/></svg></button>
          </div>
        </div>
        <div class="cart-line-price"><strong>${priceText(Number.isFinite(l.item.price) ? l.item.price * l.qty : null)}</strong><button class="remove-btn" data-remove="${esc(l.item.id)}">إزالة</button></div>
      </div>`).join("");
  }

  function addToCart(id) {
    const item = find(id);
    if (!item) return;
    const line = cart.find((l) => l.item.id === id);
    if (line) line.qty += 1;
    else cart.push({ item, qty: 1 });
    updateCart();
    render();
    showToast(`أُضيف «${item.title}» إلى السلة`);
  }

  grid.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) { addToCart(add.dataset.add); return; }
    const quick = e.target.closest("[data-quick]");
    if (quick) openModal(quick.dataset.quick);
  });

  $("#cartItems").addEventListener("click", (e) => {
    const inc = e.target.closest("[data-inc]");
    const dec = e.target.closest("[data-dec]");
    const rm = e.target.closest("[data-remove]");
    if (inc) { const l = cart.find((x) => x.item.id === inc.dataset.inc); if (l) l.qty++; }
    if (dec) { const l = cart.find((x) => x.item.id === dec.dataset.dec); if (l) { l.qty--; if (l.qty <= 0) cart = cart.filter((x) => x !== l); } }
    if (rm) cart = cart.filter((x) => x.item.id !== rm.dataset.remove);
    updateCart(); render();
  });

  // درج السلة
  const drawer = $("#cartDrawer");
  const drawerOverlay = $("#drawerOverlay");
  function openDrawer() { drawer.classList.add("open"); drawerOverlay.hidden = false; drawer.setAttribute("aria-hidden", "false"); }
  function closeDrawer() { drawer.classList.remove("open"); drawerOverlay.hidden = true; drawer.setAttribute("aria-hidden", "true"); }
  $("#cartToggle").addEventListener("click", openDrawer);
  $("#drawerClose").addEventListener("click", closeDrawer);
  drawerOverlay.addEventListener("click", closeDrawer);
  $("#checkoutBtn").addEventListener("click", () => showToast("سيتم تفعيل الدفع بعد ربط مزود الدفع بالمنصة"));

  // نافذة التفاصيل
  const modalOverlay = $("#modalOverlay");
  let modalId = null;
  function openModal(id) {
    const p = find(id);
    if (!p) return;
    modalId = id;
    const art = $("#modalArt");
    art.className = "modal-art " + p.art;
    art.innerHTML = `<span>${esc(p.glyph)}</span>`;
    $("#modalBadge").textContent = TYPE_LABEL[p.type] || p.category;
    $("#modalTitle").textContent = p.title;
    $("#modalSummary").textContent = p.summary;
    $("#modalDesc").textContent = p.desc;
    $("#modalRating").textContent = (p.rating === null || !Number.isFinite(p.rating)) ? "—" : p.rating.toFixed(1);
    $("#modalCategory").textContent = p.category;
    $("#modalPrice").textContent = priceText(p.price);
    modalOverlay.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeModal() { modalOverlay.hidden = true; document.body.style.overflow = ""; modalId = null; }
  $("#modalClose").addEventListener("click", closeModal);
  modalOverlay.addEventListener("click", (e) => { if (e.target === modalOverlay) closeModal(); });
  $("#modalAdd").addEventListener("click", () => { if (modalId) addToCart(modalId); closeModal(); openDrawer(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeModal(); closeDrawer(); } });

  // المظهر
  const root = document.documentElement;
  const themeToggle = $("#themeToggle");
  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    themeToggle?.setAttribute("aria-pressed", String(theme === "dark"));
  }
  const saved = (() => { try { return localStorage.getItem("alassli-theme") || localStorage.getItem("multazim-theme"); } catch { return null; } })();
  const forced = new URLSearchParams(location.search).get("theme");
  applyTheme(forced === "light" || forced === "dark" ? forced : saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  themeToggle?.addEventListener("click", () => {
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    try { localStorage.setItem("alassli-theme", next); } catch {}
  });

  // قائمة الجوال وإبراز الرابط النشط
  $("#menuToggle")?.addEventListener("click", () => {
    const nav = $("#mainNav");
    nav.classList.toggle("open");
    $("#menuToggle").setAttribute("aria-expanded", String(nav.classList.contains("open")));
  });
  $$(".main-nav a").forEach((a) => a.addEventListener("click", () => $("#mainNav").classList.remove("open")));
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        $$(".main-nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${entry.target.id}`));
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    ["top", "catalog", "why", "contact"].forEach((id) => { const el = document.getElementById(id); if (el) observer.observe(el); });
  }

  updateCart();
  loadCatalog();
})();
