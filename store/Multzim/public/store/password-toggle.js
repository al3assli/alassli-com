/* alassli — إظهار/إخفاء كلمة المرور (زر العين) */
(function () {
  "use strict";

  function bind(btn) {
    if (btn.dataset.pwBound) return;
    btn.dataset.pwBound = "1";
    btn.addEventListener("click", function () {
      var input = document.getElementById(btn.getAttribute("data-pw-target"));
      if (!input) return;
      var reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      btn.classList.toggle("revealed", reveal);
      btn.setAttribute("aria-pressed", String(reveal));
      btn.setAttribute("aria-label", reveal ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    });
  }

  function init() {
    var buttons = document.querySelectorAll(".pw-toggle");
    for (var i = 0; i < buttons.length; i++) bind(buttons[i]);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
