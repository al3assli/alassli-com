/* ==========================================================================
   alassli.com — التفاعلات
   ========================================================================== */

(function () {
  "use strict";

  var root = document.documentElement;
  var themeBtn = document.getElementById("themeToggle");
  var menuBtn = document.getElementById("menuToggle");
  var header = document.querySelector(".site-header");
  var nav = document.getElementById("nav");

  /* ---------- المظهر (فاتح / داكن) ---------- */

  function syncThemeButton() {
    if (!themeBtn) return;
    var dark = root.getAttribute("data-theme") === "dark";
    themeBtn.setAttribute("aria-pressed", String(dark));
    themeBtn.setAttribute("aria-label", dark ? "التبديل إلى المظهر الفاتح" : "التبديل إلى المظهر الداكن");
  }

  syncThemeButton();

  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("theme", next);
      } catch (e) {}
      syncThemeButton();
    });
  }

  /* ---------- قائمة الجوال ---------- */

  function setMenu(open) {
    if (!header || !menuBtn) return;
    header.classList.toggle("nav-open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.setAttribute("aria-label", open ? "إغلاق القائمة" : "فتح القائمة");
  }

  if (menuBtn && header && nav) {
    menuBtn.addEventListener("click", function () {
      setMenu(!header.classList.contains("nav-open"));
    });

    nav.addEventListener("click", function (event) {
      if (event.target.closest("a")) setMenu(false);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && header.classList.contains("nav-open")) {
        setMenu(false);
        menuBtn.focus();
      }
    });

    var desktop = window.matchMedia("(min-width: 781px)");
    var onChange = function (event) {
      if (event.matches) setMenu(false);
    };

    if (typeof desktop.addEventListener === "function") {
      desktop.addEventListener("change", onChange);
    } else if (typeof desktop.addListener === "function") {
      desktop.addListener(onChange);
    }
  }

  /* ---------- الظهور التدريجي ---------- */

  var reveals = document.querySelectorAll(".reveal");
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (reduceMotion || !("IntersectionObserver" in window)) {
    Array.prototype.forEach.call(reveals, function (el) {
      el.classList.add("in");
    });
  } else {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" }
    );

    Array.prototype.forEach.call(reveals, function (el) {
      observer.observe(el);
    });

    /* شبكة أمان: لا تُبقِ أي عنصر ظاهر مبدئيًا مخفيًا */
    window.setTimeout(function () {
      Array.prototype.forEach.call(reveals, function (el) {
        if (el.getBoundingClientRect().top < window.innerHeight + 120) {
          el.classList.add("in");
        }
      });
    }, 1200);
  }

  /* ---------- السنة في التذييل ---------- */

  var yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
