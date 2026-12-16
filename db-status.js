/* ==========================================================================
   alassli — لوحة حالة قاعدة البيانات
   تقرأ db-status.php (تجمعات فقط، دون أي سجلات أو بيانات شخصية).
   ========================================================================== */
(function () {
  "use strict";

  var section = document.getElementById("dbStatusSection");
  if (!section) return;

  var panel = document.getElementById("dbPanel");
  var stateEl = document.getElementById("dbState");
  var subEl = document.getElementById("dbSub");
  var latencyEl = document.getElementById("dbLatency");
  var rowsEl = document.getElementById("dbRows");
  var tablesEl = document.getElementById("dbTables");
  var checkedEl = document.getElementById("dbChecked");
  var tableList = document.getElementById("dbTableList");
  var checkList = document.getElementById("dbCheckList");
  var emptyEl = document.getElementById("dbEmpty");
  var noteEl = document.getElementById("dbNote");
  var refreshBtn = document.getElementById("dbRefresh");

  if (!panel || !stateEl || !subEl) return;

  var numberFormat = new Intl.NumberFormat("en-US");
  var isLoading = false;

  function setState(kind, title, subtitle) {
    panel.setAttribute("data-state", kind);
    stateEl.textContent = title;
    if (subtitle !== undefined) subEl.textContent = subtitle;
  }

  function formatNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? numberFormat.format(value) : "—";
  }

  function formatTime(value) {
    if (!value) return "—";
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    try {
      return new Intl.DateTimeFormat("ar", {
        calendar: "gregory",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }).format(date);
    } catch (error) {
      return date.toLocaleString();
    }
  }

  function clearList(list) {
    while (list.firstChild) list.removeChild(list.firstChild);
  }

  function renderTables(tables) {
    clearList(tableList);
    if (!Array.isArray(tables) || tables.length === 0) {
      var empty = document.createElement("li");
      empty.className = "db-table is-empty";
      empty.textContent = "لا توجد جداول متاحة.";
      tableList.appendChild(empty);
      return;
    }

    tables.forEach(function (table) {
      var item = document.createElement("li");
      item.className = "db-table";

      var name = document.createElement("span");
      name.className = "db-table-name";
      name.textContent = table.label || table.name || "جدول";

      var count = document.createElement("strong");
      count.className = "db-table-count";
      if (table.count === null || table.count === undefined) {
        count.textContent = table.state === "restricted" ? "مقيّد" : "—";
        item.classList.add(table.state === "restricted" ? "is-restricted" : "is-error");
      } else {
        count.textContent = formatNumber(table.count);
      }

      item.appendChild(name);
      item.appendChild(count);
      tableList.appendChild(item);
    });
  }

  function renderChecks(checks) {
    clearList(checkList);
    var items = Array.isArray(checks) ? checks.slice() : [];

    function rank(check) {
      if (check.ok === false) return check.severity === "error" ? 0 : 1;
      if (check.ok === true) return 2;
      return 3;
    }
    items.sort(function (a, b) { return rank(a) - rank(b); });

    if (items.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    items.forEach(function (check) {
      var item = document.createElement("li");
      var kind = "unknown";
      var icon = "?";

      if (check.ok === true) {
        kind = "ok";
        icon = "✓";
      } else if (check.ok === false) {
        kind = check.severity === "error" ? "error" : "warning";
        icon = kind === "error" ? "×" : "!";
      }

      item.className = "db-check is-" + kind;

      var badge = document.createElement("span");
      badge.className = "db-check-icon";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = icon;

      var label = document.createElement("span");
      label.className = "db-check-label";
      label.textContent = check.label || check.id || "فحص";

      var value = document.createElement("span");
      value.className = "db-check-count";
      if (check.ok === true) {
        value.textContent = "سليم";
      } else if (check.ok === null || check.ok === undefined) {
        value.textContent = "غير متاح";
      } else {
        value.textContent = formatNumber(check.count);
      }

      item.appendChild(badge);
      item.appendChild(label);
      item.appendChild(value);
      checkList.appendChild(item);
    });
  }

  function renderNotes(data) {
    if (!noteEl) return;
    var parts = ["فحص تلقائي كل دقيقة."];
    if (data.project) parts.push("المشروع: " + data.project + ".");
    parts.push("لا تُعرض بيانات السجلات، فقط الحالة والأعداد.");
    noteEl.textContent = parts.join(" ");
  }

  function render(data) {
    var connected = Boolean(data && data.connected);
    var configured = Boolean(data && data.configured);

    if (latencyEl) latencyEl.textContent = data && data.latency_ms !== null && data.latency_ms !== undefined ? data.latency_ms + " ms" : "—";
    if (rowsEl) rowsEl.textContent = data && data.totals ? formatNumber(data.totals.rows) : "—";
    if (tablesEl) {
      tablesEl.textContent = data && data.totals && data.totals.reachable !== undefined
        ? formatNumber(data.totals.reachable) + " / " + formatNumber(data.totals.tables)
        : "—";
    }
    if (checkedEl) checkedEl.textContent = data && data.checked_at ? formatTime(data.checked_at) : "—";

    if (!configured) {
      setState("idle", "غير مهيأة", "لم تُضف مفاتيح قاعدة البيانات إلى الخادم بعد.");
      renderTables([]);
      renderChecks([]);
      if (emptyEl) emptyEl.hidden = false;
      return;
    }

    if (!connected) {
      setState("error", "غير متصلة", "تعذّر الوصول إلى قاعدة البيانات. تحقّق من المشروع ثم أعد المحاولة.");
      renderTables(data.tables || []);
      renderChecks(data.checks || []);
      renderNotes(data);
      return;
    }

    var summary = (data && data.summary) || { errors: 0, warnings: 0, passed: 0, skipped: 0 };
    if (summary.errors > 0) {
      setState("error", "متصلة · تحتاج مراجعة", summary.errors + " خطأ و" + summary.warnings + " تنبيه في سلامة البيانات.");
    } else if (summary.warnings > 0) {
      setState("warn", "متصلة · ملاحظات", summary.warnings + " تنبيه، ولا توجد أخطاء في سلامة البيانات.");
    } else {
      setState("ok", "متصلة", "الاتصال سليم وكل فحوص السلامة ناجحة.");
    }

    renderTables(data.tables || []);
    renderChecks(data.checks || []);
    renderNotes(data);
  }

  function showTransportError() {
    setState("error", "الفحص غير متاح", "تعذّر تنفيذ الفحص. تأكد من أن خدمة PHP تعمل على الاستضافة.");
    if (latencyEl) latencyEl.textContent = "—";
    if (rowsEl) rowsEl.textContent = "—";
    if (tablesEl) tablesEl.textContent = "—";
    if (checkedEl) checkedEl.textContent = "—";
    renderTables([]);
    renderChecks([]);
    if (emptyEl) emptyEl.hidden = false;
  }

  function load() {
    if (isLoading) return;
    isLoading = true;
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = "جارٍ الفحص…";
    }
    setState("loading", "جارٍ الفحص…", "يتم التحقق من الاتصال والجداول وسلامة البيانات.");

    fetch("db-status.php", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (data) {
        render(data);
      })
      .catch(function () {
        showTransportError();
      })
      .then(function () {
        isLoading = false;
        if (refreshBtn) {
          refreshBtn.disabled = false;
          refreshBtn.textContent = "إعادة الفحص";
        }
      });
  }

  if (refreshBtn) refreshBtn.addEventListener("click", load);

  load();

  window.setInterval(function () {
    if (document.visibilityState !== "hidden" && !isLoading) load();
  }, 60000);
})();
