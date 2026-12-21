/* alassli — إنشاء حساب */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";
  const form = document.getElementById("registerForm");
  const message = document.getElementById("message");
  const submitBtn = document.getElementById("submitBtn");

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `auth-message show ${type}`;
  }

  function storeSession(data) {
    if (data.access_token) localStorage.setItem("access_token", data.access_token);
    if (data.refresh_token) localStorage.setItem("refresh_token", data.refresh_token);
    if (data.user && data.user.email) localStorage.setItem("user_email", data.user.email);
    if (data.profile && data.profile.display_name) localStorage.setItem("user_name", data.profile.display_name);
    if (data.membership && data.membership.role) localStorage.setItem("user_role", data.membership.role);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const full_name = document.getElementById("full_name").value.trim();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const phone = document.getElementById("phone").value.trim();
    const role = document.getElementById("role").value;
    const organization_name = document.getElementById("organization_name").value.trim();

    if (!full_name || !email || !password) {
      showMessage("يرجى إدخال الاسم والبريد الإلكتروني وكلمة المرور.", "error");
      return;
    }
    if (password.length < 8) {
      showMessage("كلمة المرور يجب أن تكون 8 أحرف على الأقل.", "error");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري إنشاء الحساب…";
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name, email, password, phone: phone || undefined, role, organization_name: organization_name || undefined })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.message || "تعذر إنشاء الحساب، حاول مجددًا.");

      const data = payload.data || {};
      storeSession(data);
      if (data.access_token) {
        showMessage("تم إنشاء الحساب بنجاح، جاري التحويل…", "success");
        window.location.href = "/store";
      } else {
        showMessage("تم إنشاء الحساب. سجّل الدخول للمتابعة.", "success");
        submitBtn.disabled = false;
        submitBtn.textContent = "إنشاء حساب آخر";
        setTimeout(() => { window.location.href = "/store/login.html"; }, 1600);
      }
    } catch (error) {
      showMessage(error.message || "تعذر إنشاء الحساب، حاول مجددًا.", "error");
      submitBtn.disabled = false;
      submitBtn.textContent = "إنشاء الحساب";
    }
  });
})();
