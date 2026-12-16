/* ==========================================================================
   alassli — مقدّر المشروع
   يحسب نطاق السعر والمدة التقديرية محليًا دون أي اعتماديات.
   ========================================================================== */
(function () {
  "use strict";

  var root = document.getElementById("projectEstimator");
  if (!root) return;

  var STORAGE_KEY = "alassli.estimator.v1";
  var numberFormat = new Intl.NumberFormat("en-US");
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var TYPES = {
    landing: {
      label: "صفحة هبوط",
      short: "صفحة واحدة واضحة لهدف واحد",
      base: 1500,
      days: [5, 7],
      included: 1,
      max: 6,
      unitPrice: 250,
      unitsLabel: "الصفحات",
      extraTotal: "صفحات إضافية",
      unit: {
        one: "صفحة واحدة",
        two: "صفحتان",
        few: "صفحات",
        many: "صفحة"
      },
      extra: {
        one: "صفحة إضافية واحدة",
        two: "صفحتان إضافيتان",
        few: "صفحات إضافية",
        many: "صفحة إضافية"
      },
      addons: ["content", "bilingual", "seo", "brand"]
    },
    website: {
      label: "موقع تعريفي متكامل",
      short: "موقع متعدد الأقسام يبني الثقة",
      base: 4000,
      days: [10, 14],
      included: 5,
      max: 12,
      unitPrice: 350,
      unitsLabel: "الصفحات",
      extraTotal: "صفحات إضافية",
      unit: {
        one: "صفحة واحدة",
        two: "صفحتان",
        few: "صفحات",
        many: "صفحة"
      },
      extra: {
        one: "صفحة إضافية واحدة",
        two: "صفحتان إضافيتان",
        few: "صفحات إضافية",
        many: "صفحة إضافية"
      },
      addons: ["content", "bilingual", "seo", "brand", "auth", "payment"]
    },
    uiux: {
      label: "تصميم واجهة UI/UX",
      short: "واجهات وتجربة استخدام جاهزة للتطوير",
      base: 2500,
      days: [7, 10],
      included: 5,
      max: 15,
      unitPrice: 300,
      unitsLabel: "الشاشات",
      extraTotal: "شاشات إضافية",
      unit: {
        one: "شاشة واحدة",
        two: "شاشتان",
        few: "شاشات",
        many: "شاشة"
      },
      extra: {
        one: "شاشة إضافية واحدة",
        two: "شاشتان إضافيتان",
        few: "شاشات إضافية",
        many: "شاشة إضافية"
      },
      addons: ["uxwriting", "bilingual", "designsystem", "prototype", "brand"]
    }
  };

  var ADDONS = {
    content: {
      label: "كتابة المحتوى",
      desc: "نصوص عربية جاهزة للنشر",
      price: 400,
      days: 2
    },
    uxwriting: {
      label: "نصوص الواجهة",
      desc: "UX Writing مختصر وواضح",
      price: 350,
      days: 2
    },
    bilingual: {
      label: "دعم لغتين",
      desc: "نسخة عربية وإنجليزية",
      price: 800,
      days: 3
    },
    seo: {
      label: "SEO متقدم",
      desc: "بنية وبيانات وصفية وأداء",
      price: 500,
      days: 2
    },
    brand: {
      label: "هوية بصرية",
      desc: "شعار وألوان وخطوط",
      price: 900,
      days: 4
    },
    auth: {
      label: "لوحة تحكم",
      desc: "تسجيل دخول وصلاحيات",
      price: 1400,
      days: 4
    },
    payment: {
      label: "الدفع الإلكتروني",
      desc: "بوابة دفع وربط الطلبات",
      price: 1200,
      days: 3
    },
    designsystem: {
      label: "نظام تصميم",
      desc: "مكوّنات قابلة لإعادة الاستخدام",
      price: 700,
      days: 2
    },
    prototype: {
      label: "نموذج تفاعلي",
      desc: "Prototype قابل للنقر",
      price: 600,
      days: 2
    }
  };

  var typesEl = document.getElementById("estimateTypes");
  var addonsEl = document.getElementById("estimateAddons");
  var units = document.getElementById("estimateUnits");
  var unitsLabel = document.getElementById("estimateUnitsLabel");
  var unitsValue = document.getElementById("estimateUnitsValue");
  var unitsHint = document.getElementById("estimateUnitsHint");
  var typeLabel = document.getElementById("estimateSummaryTitle");
  var sizeLabel = document.getElementById("estimateSize");
  var tagsEl = document.getElementById("estimateTags");
  var baseEl = document.getElementById("estimateBase");
  var extraEl = document.getElementById("estimateExtra");
  var extraRow = document.getElementById("estimateExtraRow");
  var extraLabelEl = document.getElementById("estimateExtraLabel");
  var addonsTotalEl = document.getElementById("estimateAddonsTotal");
  var addonRow = document.getElementById("estimateAddonRow");
  var priorityEl = document.getElementById("estimatePriority");
  var priorityRow = document.getElementById("estimatePriorityRow");
  var priceEl = document.getElementById("estimatePrice");
  var durationEl = document.getElementById("estimateDuration");
  var sendEl = document.getElementById("estimateSend");
  var copyEl = document.getElementById("estimateCopy");
  var copyStatus = document.getElementById("estimateCopyStatus");
  var resetEl = document.getElementById("estimateReset");
  var announceEl = document.getElementById("estimateStatus");

  if (!typesEl || !addonsEl || !units) return;

  var state = loadState();
  var copyTimer = null;

  /* ---------- أدوات مساعدة ---------- */

  function formatMoney(value) {
    return numberFormat.format(Math.round(value));
  }

  function roundTo(value, step) {
    return Math.round(value / step) * step;
  }

  function countLabel(n, unit) {
    if (n === 1) return unit.one;
    if (n === 2) return unit.two;
    if (n >= 3 && n <= 10) return n + " " + unit.few;
    return n + " " + unit.many;
  }

  function extraLabel(n, type) {
    if (n === 1) return type.extra.one;
    if (n === 2) return type.extra.two;
    if (n >= 3 && n <= 10) return n + " " + type.extra.few;
    return n + " " + type.extra.many;
  }

  function isolateLtr(text) {
    return "\u2066" + text + "\u2069";
  }

  function countUnit(max) {
    return max <= 10 ? "أيام" : "يومًا";
  }

  function daysRangeLabel(min, max) {
    if (min === max) return daysCount(min) + " عمل";
    var noun = max <= 10 ? "أيام" : "يوم";
    return isolateLtr(min + "–" + max) + " " + noun + " عمل";
  }

  function daysCount(n) {
    if (n === 1) return "يوم واحد";
    if (n === 2) return "يومان";
    if (n >= 3 && n <= 10) return n + " أيام";
    return n + " يومًا";
  }

  function speedLabel() {
    return state.speed === "fast" ? "سريع (أولوية)" : "عادي";
  }

  function defaultState() {
    return {
      type: "landing",
      units: TYPES.landing.included,
      addons: {},
      speed: "normal"
    };
  }

  function loadState() {
    var next = defaultState();
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return next;
      var data = JSON.parse(raw);
      if (!data || !TYPES[data.type]) return next;

      var type = TYPES[data.type];
      next.type = data.type;

      var value = Number(data.units);
      next.units = isFinite(value)
        ? Math.min(type.max, Math.max(type.included, Math.round(value)))
        : type.included;

      next.speed = data.speed === "fast" ? "fast" : "normal";

      if (data.addons && typeof data.addons === "object") {
        type.addons.forEach(function (id) {
          if (data.addons[id] === true && ADDONS[id]) next.addons[id] = true;
        });
      }
    } catch (error) {}
    return next;
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {}
  }

  function keepAllowedAddons(addons, type) {
    var next = {};
    type.addons.forEach(function (id) {
      if (addons[id]) next[id] = true;
    });
    return next;
  }

  /* ---------- البناء ---------- */

  function buildTypes() {
    var html = "";
    Object.keys(TYPES).forEach(function (id) {
      var type = TYPES[id];
      html +=
        '<label class="estimate-type">' +
          '<input type="radio" name="projectType" value="' + id + '"' + (state.type === id ? " checked" : "") + " />" +
          '<span class="estimate-type-body">' +
            '<span class="estimate-type-top">' +
              '<span class="estimate-type-name">' + type.label + "</span>" +
              '<span class="estimate-type-price">من ' + formatMoney(type.base) + "</span>" +
            "</span>" +
            '<span class="estimate-type-desc">' + type.short + "</span>" +
            '<span class="estimate-type-meta">' + isolateLtr(type.days[0] + "–" + type.days[1]) + " " + countUnit(type.days[1]) + "</span>" +
          "</span>" +
        "</label>";
    });
    typesEl.innerHTML = html;
  }

  function buildAddons() {
    var type = TYPES[state.type];
    addonsEl.innerHTML = type.addons.map(function (id) {
      var addon = ADDONS[id];
      return (
        '<label class="estimate-addon">' +
          '<input type="checkbox" name="addon" value="' + id + '"' + (state.addons[id] ? " checked" : "") + " />" +
          '<span class="estimate-addon-body">' +
            '<span class="estimate-addon-top">' +
              '<span class="estimate-addon-name">' + addon.label + "</span>" +
              '<span class="estimate-addon-price">+' + formatMoney(addon.price) + "</span>" +
            "</span>" +
            '<span class="estimate-addon-desc">' + addon.desc + "</span>" +
          "</span>" +
        "</label>"
      );
    }).join("");
  }

  function syncRange() {
    var type = TYPES[state.type];
    var min = type.included;
    var max = type.max;
    var extra = state.units - min;

    units.min = String(min);
    units.max = String(max);
    units.value = String(state.units);

    unitsLabel.textContent = "عدد " + type.unitsLabel;
    unitsValue.textContent = countLabel(state.units, type.unit);
    units.setAttribute("aria-valuetext", countLabel(state.units, type.unit));

    if (extra > 0) {
      unitsHint.textContent =
        extraLabel(extra, type) +
        " × " + formatMoney(type.unitPrice) +
        " = " + formatMoney(extra * type.unitPrice) + " ر.س.";
    } else {
      unitsHint.textContent =
        "يشمل الأساس " + countLabel(min, type.unit) +
        ". كل " + type.unit.many + " إضافية +" + formatMoney(type.unitPrice) + " ر.س.";
    }

    var percent = max === min ? 100 : ((state.units - min) / (max - min)) * 100;
    units.style.setProperty("--range-progress", percent + "%");
  }

  function syncForm() {
    syncRange();

    var typeInput = root.querySelector('input[name="projectType"][value="' + state.type + '"]');
    if (typeInput) typeInput.checked = true;

    var speedInput = root.querySelector('input[name="speed"][value="' + state.speed + '"]');
    if (speedInput) speedInput.checked = true;
  }

  /* ---------- الحساب ---------- */

  function calculate() {
    var type = TYPES[state.type];
    var extraUnits = Math.max(0, state.units - type.included);
    var extraPrice = extraUnits * type.unitPrice;
    var addonPrice = 0;
    var addonDays = 0;
    var addonLabels = [];

    type.addons.forEach(function (id) {
      if (!state.addons[id] || !ADDONS[id]) return;
      var addon = ADDONS[id];
      addonPrice += addon.price;
      addonDays += addon.days;
      addonLabels.push(addon);
    });

    var subtotal = type.base + extraPrice + addonPrice;
    var priority = state.speed === "fast" ? Math.round(subtotal * 0.25) : 0;
    var total = subtotal + priority;
    var low = roundTo(total, 50);
    var high = roundTo(total * 1.18, 50);
    if (high <= low) high = low + 250;

    var daysMin = type.days[0] + addonDays;
    var daysMax = type.days[1] + addonDays;

    if (state.speed === "fast") {
      daysMin = Math.max(3, Math.round(daysMin * 0.65));
      daysMax = Math.max(daysMin + 1, Math.round(daysMax * 0.65));
    }

    return {
      type: type,
      extraUnits: extraUnits,
      extraPrice: extraPrice,
      addonPrice: addonPrice,
      addonLabels: addonLabels,
      subtotal: subtotal,
      priority: priority,
      total: total,
      low: low,
      high: high,
      daysMin: daysMin,
      daysMax: daysMax
    };
  }

  function summaryText(result) {
    var lines = [
      "مرحبًا،",
      "",
      "أرغب في مناقشة مشروع:",
      "• النوع: " + result.type.label,
      "• الحجم: " + countLabel(state.units, result.type.unit)
    ];

    if (result.extraUnits > 0) {
      lines.push(
        "• إضافي: " + extraLabel(result.extraUnits, result.type) +
        " (+" + formatMoney(result.extraPrice) + " ر.س)"
      );
    }

    if (result.addonLabels.length > 0) {
      lines.push("• المزايا: " + result.addonLabels.map(function (addon) {
        return addon.label;
      }).join("، "));
    }

    lines.push("• التسليم: " + speedLabel());
    lines.push("• النطاق التقديري: " + formatMoney(result.low) + " – " + formatMoney(result.high) + " ر.س");
    lines.push("• المدة التقديرية: " + daysRangeLabel(result.daysMin, result.daysMax));
    lines.push("", "الاسم:", "رابط النشاط (إن وجد):", "ملاحظات إضافية:");

    return lines.join("\n");
  }

  function renderTags(result) {
    var tags = [];

    if (result.extraUnits > 0) {
      tags.push(extraLabel(result.extraUnits, result.type));
    }

    result.addonLabels.forEach(function (addon) {
      tags.push(addon.label);
    });

    if (state.speed === "fast") tags.push("أولوية التسليم");

    tagsEl.innerHTML = "";

    if (tags.length === 0) {
      var empty = document.createElement("li");
      empty.className = "is-empty";
      empty.textContent = "بدون إضافات";
      tagsEl.appendChild(empty);
      return;
    }

    tags.forEach(function (label) {
      var item = document.createElement("li");
      item.textContent = label;
      tagsEl.appendChild(item);
    });
  }

  function render(options) {
    var result = calculate();

    typeLabel.textContent = result.type.label;
    sizeLabel.textContent =
      countLabel(state.units, result.type.unit) +
      (result.extraUnits > 0 ? " · " + extraLabel(result.extraUnits, result.type) : "");

    baseEl.textContent = formatMoney(result.type.base);
    extraEl.textContent = formatMoney(result.extraPrice);
    if (extraLabelEl) extraLabelEl.textContent = result.type.extraTotal;
    addonsTotalEl.textContent = formatMoney(result.addonPrice);
    priorityEl.textContent = formatMoney(result.priority);

    extraRow.hidden = result.extraUnits === 0;
    addonRow.hidden = result.addonPrice === 0;
    priorityRow.hidden = result.priority === 0;

    priceEl.textContent = formatMoney(result.low) + " – " + formatMoney(result.high);
    durationEl.textContent = daysRangeLabel(result.daysMin, result.daysMax);

    renderTags(result);

    if (sendEl) {
      sendEl.href =
        "mailto:contact@alassli.com?subject=" +
        encodeURIComponent("طلب مشروع: " + result.type.label) +
        "&body=" +
        encodeURIComponent(summaryText(result));
    }

    if (options && options.animate && !reduceMotion) {
      priceEl.classList.remove("is-bumped");
      void priceEl.offsetWidth;
      priceEl.classList.add("is-bumped");
    }
  }

  function announce() {
    if (!announceEl) return;
    var result = calculate();
    announceEl.textContent =
      "التقدير الحالي " + formatMoney(result.low) +
      " إلى " + formatMoney(result.high) +
      " ريال، والمدة " + daysRangeLabel(result.daysMin, result.daysMax) + ".";
  }

  /* ---------- النسخ ---------- */

  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-9999px";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();

    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }

    document.body.removeChild(area);
    return ok;
  }

  function showCopyStatus(message) {
    if (!copyStatus) return;
    copyStatus.textContent = message;
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(function () {
      copyStatus.textContent = "";
    }, 3000);
  }

  function copySummary() {
    var text = summaryText(calculate());

    function finish(ok) {
      showCopyStatus(ok ? "تم نسخ ملخص المشروع." : "تعذّر النسخ. جرّب تحديد النص يدويًا.");
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text).then(function () {
        finish(true);
      }).catch(function () {
        finish(fallbackCopy(text));
      });
    } else {
      finish(fallbackCopy(text));
    }
  }

  /* ---------- الأحداث ---------- */

  root.addEventListener("change", function (event) {
    var input = event.target;

    if (input === units) {
      announce();
      return;
    }

    if (input.name === "projectType") {
      state.type = input.value;
      state.units = TYPES[state.type].included;
      state.addons = keepAllowedAddons(state.addons, TYPES[state.type]);
      buildAddons();
      syncForm();
      render({ animate: true });
      saveState();
      announce();
      return;
    }

    if (input.name === "addon") {
      state.addons[input.value] = input.checked;
      if (!input.checked) delete state.addons[input.value];
      render({ animate: true });
      saveState();
      announce();
      return;
    }

    if (input.name === "speed") {
      state.speed = input.value;
      render({ animate: true });
      saveState();
      announce();
    }
  });

  units.addEventListener("input", function () {
    state.units = Number(units.value);
    syncRange();
    render();
    saveState();
  });

  if (copyEl) copyEl.addEventListener("click", copySummary);

  if (resetEl) {
    resetEl.addEventListener("click", function () {
      state = defaultState();
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch (error) {}
      buildTypes();
      buildAddons();
      syncForm();
      render({ animate: true });
      announce();
      showCopyStatus("تمت إعادة الضبط.");
    });
  }

  /* ---------- التشغيل ---------- */

  buildTypes();
  buildAddons();
  syncForm();
  render();
  root.classList.add("is-ready");
})();
