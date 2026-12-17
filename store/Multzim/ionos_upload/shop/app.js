/* alassli — واجهة المتجر العام (محسّنة) */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";
  const AUTH_TOKEN = localStorage.getItem("access_token") || "";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const money = (n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n) + " ر.س";
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let products = [];
  let services = [];
  const state = { type: "all", category: "الكل", search: "", sort: "featured", maxPrice: 5000, ratingMin: false };
  let cart = JSON.parse(localStorage.getItem("alassli_cart") || "[]");

  const grid = $("#productGrid");
  const resultCount = $("#resultCount");
  const emptyState = $("#emptyState");
  const toast = $("#toast");
  const cartCount = $("#cartCount");
  const cartModal = $("#cartModal");
  const cartItems = $("#cartItems");
  const cartTotal = $("#cartTotal");
  let toastTimer;

  function showToast(msg, type = "info") {
    if (!toast) return;
    toast.textContent = msg;
    toast.className = "toast show " + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
  }

  function updateCartBadge() {
    if (!cartCount) return;
    const total = cart.reduce((sum, item) => sum + item.quantity, 0);
    cartCount.textContent = total;
    cartCount.style.display = total > 0 ? "inline-block" : "none";
  }

  function saveCart() {
    localStorage.setItem("alassli_cart", JSON.stringify(cart));
    updateCartBadge();
    renderCart();
  }

  function addToCart(item) {
    const existing = cart.find(i => i.id === item.id);
    if (existing) {
      existing.quantity += 1;
    } else {
      cart.push({ ...item, quantity: 1 });
    }
    saveCart();
    showToast(`تم إضافة ${esc(item.title)} إلى السلة`, "success");
  }

  function renderCart() {
    if (!cartItems || !cartTotal) return;
    cartItems.innerHTML = "";
    let total = 0;
    if (cart.length === 0) {
      cartItems.innerHTML = "<p class='empty-cart'>السلة فارغة</p>";
    } else {
      cart.forEach((item, index) => {
        const itemTotal = Number(item.price_minor || 0) * item.quantity;
        total += itemTotal;
        const el = document.createElement("div");
        el.className = "cart-item";
        el.innerHTML = `
          <div class="cart-item-info">
            <div class="cart-item-title">${esc(item.title)}</div>
            <div class="cart-item-price">${money(item.price_minor)}</div>
          </div>
          <div class="cart-item-controls">
            <button class="qty-btn minus" data-index="${index}">−</button>
            <span class="qty-val">${item.quantity}</span>
            <button class="qty-btn plus" data-index="${index}">+</button>
            <button class="remove-btn" data-index="${index}">حذف</button>
          </div>
        `;
        cartItems.appendChild(el);
      });
    }
    cartTotal.textContent = money(Math.round(total / 100) * 100);

    $$(".qty-btn.minus").forEach(btn => btn.addEventListener("click", (e) => {
      const idx = Number(e.target.dataset.index);
      if (cart[idx].quantity > 1) cart[idx].quantity--;
      else cart.splice(idx, 1);
      saveCart();
    }));
    $$(".qty-btn.plus").forEach(btn => btn.addEventListener("click", (e) => {
      const idx = Number(e.target.dataset.index);
      cart[idx].quantity++;
      saveCart();
    }));
    $$(".remove-btn").forEach(btn => btn.addEventListener("click", (e) => {
      const idx = Number(e.target.dataset.index);
      cart.splice(idx, 1);
      saveCart();
    }));
  }

  function normalize(item, i, type) {
    return {
      id: item.id || `item-${i}`,
      title: item.title || "بدون عنوان",
      summary: item.summary || "",
      desc: item.description || item.summary || "",
      price_minor: Number(item.price_minor || 0),
      currency: item.currency || "SAR",
      type,
      category: item.category_id || " geral",
      image: item.image_url || "",
      rating: item.rating || 4.5,
      in_stock: item.in_stock !== false
    };
  }

  async function loadCatalog() {
    if (!grid) return;
    grid.innerHTML = "<div class='loading'>جاري تحميل المنتجات...</div>";

    try {
      const [pRes, sRes] = await Promise.all([
        fetch(`${API_BASE}/catalog/products?limit=100`, {
          headers: AUTH_TOKEN ? { "Authorization": `Bearer ${AUTH_TOKEN}` } : {}
        }),
        fetch(`${API_BASE}/catalog/services?limit=100`, {
          headers: AUTH_TOKEN ? { "Authorization": `Bearer ${AUTH_TOKEN}` } : {}
        })
      ]);

      const pJson = pRes.ok ? await pRes.json() : { data: [] };
      const sJson = sRes.ok ? await sRes.json() : { data: [] };
      const pData = Array.isArray(pJson.data) ? pJson.data : [];
      const sData = Array.isArray(sJson.data) ? sJson.data : [];

      products = pData.map((item, i) => normalize(item, i, "digital"));
      services = sData.map((item, i) => normalize(item, i + 1000, "service"));

      renderProducts();
    } catch (err) {
      console.error(err);
      grid.innerHTML = "<div class='error'>فشل تحميل المنتجات. يرجى المحاولة لاحقاً.</div>";
      showToast("فشل تحميل المنتجات", "error");
    }
  }

  function renderProducts() {
    if (!grid) return;
    let list = state.type === "all" ? [...products, ...services] :
      state.type === "products" ? products : services;

    // تصفية بحث
    if (state.search) {
      const q = state.search.toLowerCase();
      list = list.filter(i => i.title.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q));
    }

    // تصفية فئة
    if (state.category && state.category !== "الكل") {
      list = list.filter(i => i.category === state.category);
    }

    // ترتيب
    if (state.sort === "price-asc") list.sort((a, b) => a.price_minor - b.price_minor);
    if (state.sort === "price-desc") list.sort((a, b) => b.price_minor - a.price_minor);
    if (state.sort === "featured") list.sort((a, b) => b.rating - a.rating);

    // حد السعر
    list = list.filter(i => i.price_minor <= state.maxPrice * 100);

    if (!resultCount) return;
    resultCount.textContent = list.length;

    if (list.length === 0) {
      grid.innerHTML = "<div class='empty'>لا توجد منتجات تطابق البحث</div>";
      if (emptyState) emptyState.style.display = "block";
      return;
    }

    if (emptyState) emptyState.style.display = "none";

    grid.innerHTML = list.map(item => `
      <article class="product-card">
        <div class="product-image" style="background:#f0f0f0">
          ${item.image ? `<img src="${esc(item.image)}" alt="${esc(item.title)}">` : `<div class="no-img">${item.type === "service" ? "</>" : "◫"}</div>`}
        </div>
        <div class="product-info">
          <h3 class="product-title">${esc(item.title)}</h3>
          <p class="product-summary">${esc(item.summary)}</p>
          <div class="product-meta">
            <span class="price">${money(item.price_minor)}</span>
            <span class="type-badge ${item.type}">${item.type === "service" ? "خدمة" : "منتج"}</span>
          </div>
          <button class="add-to-cart" data-id="${item.id}" data-title="${esc(item.title)}" data-price="${item.price_minor}">
            إضافة للسلة
          </button>
        </div>
      </article>
    `).join("");

    $$(".add-to-cart").forEach(btn => btn.addEventListener("click", (e) => {
      const id = e.target.dataset.id;
      const title = e.target.dataset.title;
      const price = Number(e.target.dataset.price);
      const item = [...products, ...services].find(i => i.id === id) || { id, title, price_minor: price, currency: "SAR" };
      addToCart(item);
    }));
  }

  // أحداث الفلاتر
  $$(".filter-btn").forEach(btn => btn.addEventListener("click", (e) => {
    state.type = e.target.dataset.type;
    $$(".filter-btn").forEach(b => b.classList.remove("active"));
    e.target.classList.add("active");
    renderProducts();
  }));

  const searchInput = $("#searchInput");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderProducts();
    });
  }

  const sortSelect = $("#sortSelect");
  if (sortSelect) {
    sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderProducts();
    });
  }

  const priceRange = $("#priceRange");
  if (priceRange) {
    priceRange.addEventListener("input", (e) => {
      state.maxPrice = Number(e.target.value);
      $("#priceValue").textContent = state.maxPrice;
      renderProducts();
    });
  }

  // فتح وإغلاق سلة الشراء
  const cartBtn = $("#cartBtn");
  const closeCart = $("#closeCart");
  if (cartBtn) cartBtn.addEventListener("click", () => { cartModal.style.display = "flex"; renderCart(); });
  if (closeCart) closeCart.addEventListener("click", () => { cartModal.style.display = "none"; });

  // بدء التحميل
  loadCatalog();
  updateCartBadge();
  renderCart();

})();