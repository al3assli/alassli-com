/* ==========================================================================
   إعدادات متجر Ecwid — عدّل القيم هنا فقط
   ==========================================================================

   storeId: معرّف متجر Ecwid (أرقام فقط).
            تجده في لوحة Ecwid أو في رابط لوحة التحكم: my.ecwid.com/...

   products: معرّفات المنتجات التي تقابل بطاقات الخدمات في الصفحة الرئيسية.
             اتركها 0 لإبقاء زر "اطلب الخدمة" يفتح البريد كما هو.
             عند تعبئتها، يتحوّل الزر إلى صفحة المنتج داخل المتجر.
   ========================================================================== */

window.ALASSLI_ECWID = {
  storeId: "",
  products: {
    landing: 0,
    website: 0,
    uiux: 0
  }
};

(function () {
  "use strict";

  var config = window.ALASSLI_ECWID || {};
  var storeId = String(config.storeId || "").replace(/\s+/g, "");
  var hasStore = /^\d{4,}$/.test(storeId);

  if (!hasStore) return;

  /* ---------- ربط أزرار الخدمات بمنتجات المتجر ---------- */

  var productMap = config.products || {};
  var orderLinks = document.querySelectorAll("[data-ecwid-key]");

  Array.prototype.forEach.call(orderLinks, function (link) {
    var key = link.getAttribute("data-ecwid-key");
    var productId = String(productMap[key] || "").replace(/\D/g, "");
    if (!productId) return;
    link.setAttribute("href", "store.html?product=" + productId);
  });

  /* ---------- تضمين المتجر في صفحة store.html ---------- */

  var mount = document.getElementById("ecwid-store");
  if (!mount) return;

  var shell = document.getElementById("storeMount");
  var placeholder = document.getElementById("storePlaceholder");
  var status = document.getElementById("storeStatus");

  if (placeholder) placeholder.hidden = true;
  if (shell) shell.classList.add("is-loading");
  if (status) status.textContent = "جارٍ تحميل المتجر…";

  var containerId = "my-store-" + storeId;
  var container = document.createElement("div");
  container.id = containerId;
  container.className = "ecwid-embed";
  mount.appendChild(container);

  window.ecwid_script_defer = true;
  window._xnext_initialization_scripts = [
    {
      widgetType: "ProductBrowser",
      id: containerId,
      arg: [
        "id=" + containerId,
        "categoriesPerRow=3",
        "views=grid(20,3) list(60) table(60)",
        "categoryView=grid",
        "searchView=list"
      ]
    }
  ];

  function finish(message) {
    if (shell) shell.classList.remove("is-loading");
    if (status) status.textContent = message || "";
  }

  var requestedOpened = false;

  function openRequestedProduct() {
    if (requestedOpened) return;

    var id = "";
    try {
      id = new URLSearchParams(window.location.search).get("product") || "";
    } catch (e) {}

    if (!/^\d+$/.test(id)) return;
    if (!window.Ecwid || typeof window.Ecwid.openPage !== "function") return;

    requestedOpened = true;
    window.Ecwid.openPage("product", { id: Number(id) });
  }

  var script = document.createElement("script");
  script.src = "https://app.ecwid.com/script.js?" + encodeURIComponent(storeId) + "&data_platform=code";
  script.charset = "utf-8";
  script.async = true;

  script.onload = function () {
    try {
      if (window.Ecwid && typeof window.Ecwid.init === "function") {
        if (window.Ecwid.OnAPILoaded && window.Ecwid.OnAPILoaded.add) {
          window.Ecwid.OnAPILoaded.add(function () {
            window.setTimeout(openRequestedProduct, 300);
          });
        }
        window.Ecwid.init();
      }
    } catch (e) {
      finish("تعذّر تهيئة المتجر. أعد تحميل الصفحة أو راسلني مباشرة.");
      return;
    }

    window.setTimeout(function () {
      openRequestedProduct();
      finish("");
    }, 1200);
  };

  script.onerror = function () {
    finish("تعذّر تحميل المتجر. تحقّق من اتصالك ثم أعد تحميل الصفحة.");
    container.hidden = true;

    if (placeholder) {
      placeholder.hidden = false;
      var text = placeholder.querySelector("p");
      if (text) text.textContent = "تعذّر الاتصال بالمتجر الآن. حاول لاحقًا أو راسلني مباشرة.";
    }
  };

  container.appendChild(script);
})();
