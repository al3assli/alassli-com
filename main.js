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
      // Notify tech background of theme change
      if (window.__techBg && window.__techBg.onThemeChange) {
        window.__techBg.onThemeChange(next === "dark");
      }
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

  /* ---------- نموذج التواصل ---------- */

  var contactForm = document.getElementById("contactForm");
  if (contactForm) {
    var formStatus = document.getElementById("formStatus");
    var submitBtn = contactForm.querySelector('button[type="submit"]');

    contactForm.addEventListener("submit", function (event) {
      event.preventDefault();

      if (typeof contactForm.checkValidity === "function" && !contactForm.checkValidity()) {
        contactForm.reportValidity();
        return;
      }

      var payload = {};
      new FormData(contactForm).forEach(function (value, key) {
        payload[key] = value;
      });

      if (formStatus) {
        formStatus.textContent = "جارٍ إرسال الرسالة…";
        formStatus.className = "form-status";
      }
      if (submitBtn) submitBtn.disabled = true;

      var endpoint = contactForm.action;

      fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(payload)
      })
        .then(function (response) {
          return response.json();
        })
        .then(function (result) {
          if (result && (result.success === true || result.success === "true")) {
            contactForm.reset();
            if (formStatus) {
              formStatus.textContent = "تم إرسال رسالتك بنجاح. سأعود إليك خلال يوم عمل.";
              formStatus.className = "form-status is-success";
            }
          } else {
            var message = result && result.message ? result.message : "تعذر إرسال الرسالة.";
            throw new Error(message);
          }
        })
        .catch(function () {
          if (formStatus) {
            formStatus.innerHTML =
              'تعذر إرسال النموذج الآن. يمكنك مراسلتي مباشرة على ' +
              '<a href="mailto:contact@alassli.com">contact@alassli.com</a>.';
            formStatus.className = "form-status is-error";
          }
        })
        .then(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
    });

    // رسائل النموذج عند العودة من إرسال بدون JavaScript.
    try {
      var params = new URLSearchParams(window.location.search);
      var sent = params.get("sent");
      var failed = params.get("error");

      if (sent === "1" && formStatus) {
        formStatus.textContent = "تم إرسال رسالتك بنجاح. سأعود إليك خلال يوم عمل.";
        formStatus.className = "form-status is-success";
      } else if (failed === "1" && formStatus) {
        formStatus.innerHTML =
          'تعذر إرسال النموذج الآن. يمكنك مراسلتي مباشرة على ' +
          '<a href="mailto:contact@alassli.com">contact@alassli.com</a>.';
        formStatus.className = "form-status is-error";
      }

      if ((sent || failed) && window.history && window.history.replaceState) {
        window.history.replaceState({}, "", window.location.pathname + window.location.hash);
      }
    } catch (e) {}
  }

  /* ---------- بوابة دخول المطورين ---------- */

  var devForm = document.getElementById("devLoginForm");
  if (devForm) {
    var devStatus = document.getElementById("devLoginStatus");

    devForm.addEventListener("submit", function (event) {
      event.preventDefault();

      if (typeof devForm.checkValidity === "function" && !devForm.checkValidity()) {
        devForm.reportValidity();
        return;
      }

      if (devStatus) {
        devStatus.textContent = "جارٍ فتح لوحة المطور…";
        devStatus.className = "dev-login-status";
      }

      fetch("/store")
        .then(function (response) {
          return response.ok ? response.text() : "";
        })
        .then(function (html) {
          if (html && html.indexOf("app-shell") !== -1) {
            window.location.assign("/store");
            return;
          }
          if (devStatus) {
            devStatus.textContent = "اللوحة غير متاحة حاليًا على هذه الاستضافة.";
            devStatus.className = "dev-login-status is-error";
          }
        })
        .catch(function () {
          if (devStatus) {
            devStatus.textContent = "تعذر الوصول إلى اللوحة حاليًا.";
            devStatus.className = "dev-login-status is-error";
          }
        });
    });
  }

  /* ---------- خلفية تقنية تفاعلية (Canvas) ---------- */

  var canvas = document.getElementById("tech-bg");
  if (!canvas || reduceMotion) return;

  var ctx = canvas.getContext("2d");
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var width = 0, height = 0;
  var rafId = null;
  var mouse = { x: -9999, y: -9999, radius: 180 };
  var isDark = root.getAttribute("data-theme") === "dark";

  // Colors per theme
  function getColors() {
    if (isDark) {
      return {
        dot: "rgba(94, 234, 212, 0.35)",
        dotHover: "rgba(94, 234, 212, 0.85)",
        line: "rgba(94, 234, 212, 0.12)",
        lineActive: "rgba(94, 234, 212, 0.35)",
        node: "rgba(153, 246, 228, 0.6)",
        nodeBorder: "rgba(94, 234, 212, 0.4)",
        pulse: "rgba(94, 234, 212, 0.25)",
        text: "rgba(94, 234, 212, 0.15)"
      };
    }
    return {
      dot: "rgba(15, 118, 110, 0.28)",
      dotHover: "rgba(15, 118, 110, 0.8)",
      line: "rgba(15, 118, 110, 0.1)",
      lineActive: "rgba(15, 118, 110, 0.3)",
      node: "rgba(15, 118, 110, 0.5)",
      nodeBorder: "rgba(15, 118, 110, 0.35)",
      pulse: "rgba(15, 118, 110, 0.18)",
      text: "rgba(15, 118, 110, 0.1)"
    };
  }
  var colors = getColors();

  // Grid dots
  var spacing = 48;
  var cols = 0, rows = 0;
  var dots = [];

  // Floating nodes (network)
  var nodes = [];
  var maxNodes = 14;
  var connectDist = 220;

  // Code rain characters
  var codeChars = "01{}[]<>;/\\|_+-=*&^%$#@!~".split("");
  var codeColumns = [];

  function resize() {
    var rect = canvas.parentElement.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Rebuild grid
    cols = Math.ceil(width / spacing) + 1;
    rows = Math.ceil(height / spacing) + 1;
    dots = [];
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        var px = x * spacing + (spacing * 0.5);
        var py = y * spacing + (spacing * 0.5);
        dots.push({
          x: px, y: py,
          baseX: px, baseY: py,
          vx: 0, vy: 0,
          size: 1.8 + Math.random() * 1.2,
          delay: Math.random() * Math.PI * 2,
          speed: 0.008 + Math.random() * 0.012
        });
      }
    }

    // Rebuild nodes
    nodes = [];
    for (var i = 0; i < maxNodes; i++) {
      nodes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        radius: 3 + Math.random() * 4,
        pulse: 0,
        pulseDir: 1,
        hue: Math.random()
      });
    }

    // Code rain columns
    codeColumns = [];
    var colWidth = 24;
    var numCols = Math.ceil(width / colWidth);
    for (var c = 0; c < numCols; c++) {
      if (Math.random() > 0.7) continue; // sparse
      codeColumns.push({
        x: c * colWidth + colWidth * 0.5,
        y: Math.random() * -height,
        speed: 0.8 + Math.random() * 1.4,
        chars: [],
        charCount: 5 + Math.floor(Math.random() * 12)
      });
    }
  }

  function onMouseMove(e) {
    var rect = canvas.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
  }

  function onMouseLeave() {
    mouse.x = -9999;
    mouse.y = -9999;
  }

  canvas.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("mouseleave", onMouseLeave);

  // Touch support
  canvas.addEventListener("touchmove", function (e) {
    if (e.touches[0]) {
      var rect = canvas.getBoundingClientRect();
      mouse.x = e.touches[0].clientX - rect.left;
      mouse.y = e.touches[0].clientY - rect.top;
    }
  }, { passive: true });

  canvas.addEventListener("touchend", onMouseLeave);

  function updateDots() {
    var dx, dy, dist, force, fx, fy;
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];

      // Mouse interaction
      dx = mouse.x - d.x;
      dy = mouse.y - d.y;
      dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < mouse.radius && dist > 1) {
        force = (1 - dist / mouse.radius) * 18;
        fx = (dx / dist) * force;
        fy = (dy / dist) * force;
        d.vx += fx * 0.06;
        d.vy += fy * 0.06;
      }

      // Spring back to base
      dx = d.baseX - d.x;
      dy = d.baseY - d.y;
      d.vx += dx * 0.025;
      d.vy += dy * 0.025;

      // Damping
      d.vx *= 0.88;
      d.vy *= 0.88;

      d.x += d.vx;
      d.y += d.vy;

      // Subtle floating animation
      d.delay += d.speed;
      d.y += Math.sin(d.delay) * 0.15;
    }
  }

  function updateNodes() {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];

      n.x += n.vx;
      n.y += n.vy;

      // Bounce off edges
      if (n.x < n.radius || n.x > width - n.radius) n.vx *= -1;
      if (n.y < n.radius || n.y > height - n.radius) n.vy *= -1;

      // Keep in bounds
      n.x = Math.max(n.radius, Math.min(width - n.radius, n.x));
      n.y = Math.max(n.radius, Math.min(height - n.radius, n.y));

      // Pulse animation
      n.pulse += n.pulseDir * 0.015;
      if (n.pulse > 1) { n.pulse = 1; n.pulseDir = -1; }
      if (n.pulse < 0) { n.pulse = 0; n.pulseDir = 1; }
    }
  }

  function updateCodeRain() {
    for (var i = 0; i < codeColumns.length; i++) {
      var col = codeColumns[i];
      col.y += col.speed;

      // Regenerate chars occasionally
      if (Math.random() < 0.02) {
        col.chars = [];
        for (var c = 0; c < col.charCount; c++) {
          col.chars.push(codeChars[Math.floor(Math.random() * codeChars.length)]);
        }
      }

      // Reset when off screen
      if (col.y > height + col.charCount * 18) {
        col.y = Math.random() * -height * 0.5;
        col.speed = 0.8 + Math.random() * 1.4;
        col.charCount = 5 + Math.floor(Math.random() * 12);
        col.chars = [];
      }
    }
  }

  function drawDots() {
    var dx, dy, dist;
    ctx.fillStyle = colors.dot;
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      dx = mouse.x - d.x;
      dy = mouse.y - d.y;
      dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < mouse.radius) {
        ctx.fillStyle = colors.dotHover;
      } else {
        ctx.fillStyle = colors.dot;
      }
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawConnections() {
    // Dot-to-dot grid lines (subtle)
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 0.5;
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols - 1; x++) {
        var i = y * cols + x;
        var j = i + 1;
        var d1 = dots[i], d2 = dots[j];
        var dm1 = Math.sqrt((mouse.x - d1.x) ** 2 + (mouse.y - d1.y) ** 2);
        var dm2 = Math.sqrt((mouse.x - d2.x) ** 2 + (mouse.y - d2.y) ** 2);
        if (dm1 < mouse.radius || dm2 < mouse.radius) {
          ctx.strokeStyle = colors.lineActive;
        } else {
          ctx.strokeStyle = colors.line;
        }
        ctx.beginPath();
        ctx.moveTo(d1.x, d1.y);
        ctx.lineTo(d2.x, d2.y);
        ctx.stroke();
      }
    }
    for (var x = 0; x < cols; x++) {
      for (var y = 0; y < rows - 1; y++) {
        var i = y * cols + x;
        var j = i + cols;
        var d1 = dots[i], d2 = dots[j];
        var dm1 = Math.sqrt((mouse.x - d1.x) ** 2 + (mouse.y - d1.y) ** 2);
        var dm2 = Math.sqrt((mouse.x - d2.x) ** 2 + (mouse.y - d2.y) ** 2);
        if (dm1 < mouse.radius || dm2 < mouse.radius) {
          ctx.strokeStyle = colors.lineActive;
        } else {
          ctx.strokeStyle = colors.line;
        }
        ctx.beginPath();
        ctx.moveTo(d1.x, d1.y);
        ctx.lineTo(d2.x, d2.y);
        ctx.stroke();
      }
    }
  }

  function drawNodes() {
    var dx, dy, dist;
    // Node connections
    ctx.lineWidth = 0.7;
    for (var i = 0; i < nodes.length; i++) {
      for (var j = i + 1; j < nodes.length; j++) {
        var n1 = nodes[i], n2 = nodes[j];
        dx = n1.x - n2.x;
        dy = n1.y - n2.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < connectDist) {
          var opacity = 0.12 * (1 - dist / connectDist);
          ctx.strokeStyle = "rgba(94, 234, 212, " + (isDark ? opacity * 1.5 : opacity) + ")";
          ctx.beginPath();
          ctx.moveTo(n1.x, n1.y);
          ctx.lineTo(n2.x, n2.y);
          ctx.stroke();
        }
      }
    }

    // Nodes
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var r = n.radius + n.pulse * 3;

      // Outer glow
      var gradient = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, r + 8);
      gradient.addColorStop(0, isDark ? "rgba(94, 234, 212, 0.18)" : "rgba(15, 118, 110, 0.12)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r + 8, 0, Math.PI * 2);
      ctx.fill();

      // Node body
      ctx.fillStyle = isDark ? "rgba(153, 246, 228, 0.7)" : "rgba(15, 118, 110, 0.6)";
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fill();

      // Node border
      ctx.strokeStyle = isDark ? "rgba(94, 234, 212, 0.5)" : "rgba(15, 118, 110, 0.4)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.stroke();

      // Inner pulse ring
      ctx.strokeStyle = isDark ? "rgba(94, 234, 212, " + (0.25 + n.pulse * 0.25) + ")" : "rgba(15, 118, 110, " + (0.18 + n.pulse * 0.18) + ")";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r + 4 + n.pulse * 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawCodeRain() {
    ctx.font = "12px 'JetBrains Mono', 'Fira Code', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (var i = 0; i < codeColumns.length; i++) {
      var col = codeColumns[i];
      for (var c = 0; c < col.chars.length; c++) {
        var charY = col.y + c * 18;
        if (charY < -20 || charY > height + 20) continue;

        var alpha = 1 - c / col.chars.length;
        alpha *= 0.08 + Math.random() * 0.04; // very subtle

        ctx.fillStyle = isDark
          ? "rgba(94, 234, 212, " + alpha + ")"
          : "rgba(15, 118, 110, " + alpha + ")";

        ctx.fillText(col.chars[c] || codeChars[Math.floor(Math.random() * codeChars.length)], col.x, charY);
      }
    }
  }

  function render() {
    ctx.clearRect(0, 0, width, height);

    drawConnections();
    drawDots();
    drawNodes();
    drawCodeRain();

    rafId = requestAnimationFrame(render);
  }

  function onThemeChange(dark) {
    isDark = dark;
    colors = getColors();
  }

  // Handle resize
  var resizeTimer;
  function handleResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var wasRunning = !!rafId;
      if (rafId) cancelAnimationFrame(rafId);
      resize();
      if (wasRunning) render();
    }, 100);
  }

  window.addEventListener("resize", handleResize);

  // Initialize
  resize();
  render();

  // Expose for theme change
  window.__techBg = { onThemeChange: onThemeChange, destroy: function () {
    cancelAnimationFrame(rafId);
    canvas.removeEventListener("mousemove", onMouseMove);
    canvas.removeEventListener("mouseleave", onMouseLeave);
    window.removeEventListener("resize", handleResize);
    window.__techBg = null;
  }};

})();
