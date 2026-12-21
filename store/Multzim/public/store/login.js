/* alassli — تسجيل الدخول */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";
  const form = document.getElementById("loginForm");
  const message = document.getElementById("message");
  const submitBtn = document.getElementById("submitBtn");

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `auth-message show ${type}`;
  }

  function storeSession(data) {
    if (data.access_token) localStorage.setItem("access_token", data.access_token);
    if (data.refresh_token) localStorage.setItem("refresh_token", data.refresh_token);
    if (data.email) localStorage.setItem("user_email", data.email);
    if (data.profile && data.profile.display_name) localStorage.setItem("user_name", data.profile.display_name);
    if (Array.isArray(data.roles) && data.roles.length) localStorage.setItem("user_role", data.roles[0]);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    if (!email || !password) {
      showMessage("يرجى إدخال البريد الإلكتروني وكلمة المرور.", "error");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري التحقق…";
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.message || "تعذر تسجيل الدخول، حاول مجددًا.");
      storeSession(payload.data || {});
      showMessage("تم تسجيل الدخول بنجاح، جاري التحويل…", "success");
      window.location.href = "/store";
    } catch (error) {
      showMessage(error.message || "تعذر تسجيل الدخول، حاول مجددًا.", "error");
      submitBtn.disabled = false;
      submitBtn.textContent = "دخول إلى لوحة التحكم";
    }
  });

  // Sessions already active go straight to the dashboard.
  (async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) window.location.href = "/store";
    } catch {
      // Offline or expired: stay on the login page.
    }
  })();
})();
