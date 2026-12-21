/* alassli — نسيت كلمة المرور */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";
  const form = document.getElementById("forgotForm");
  const message = document.getElementById("message");
  const submitBtn = document.getElementById("submitBtn");

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `auth-message show ${type}`;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = document.getElementById("email").value.trim();
    if (!email) {
      showMessage("أدخل بريدك الإلكتروني.", "error");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الإرسال…";
    try {
      const res = await fetch(`${API_BASE}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.message || "تعذر إرسال رابط الاستعادة، حاول مجددًا.");
      showMessage(payload?.message || "إذا كان هناك حساب بهذا البريد، فستصلك رسالة استعادة خلال دقائق.", "success");
      const input = document.getElementById("email");
      if (input) input.value = "";
    } catch (error) {
      showMessage(error.message || "تعذر إرسال رابط الاستعادة، حاول مجددًا.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "إرسال رابط الاستعادة";
    }
  });
})();
