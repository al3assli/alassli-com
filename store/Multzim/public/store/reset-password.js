/* alassli — إعادة تعيين كلمة المرور عبر رابط الاستعادة */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";
  const form = document.getElementById("resetForm");
  const message = document.getElementById("message");
  const submitBtn = document.getElementById("submitBtn");
  const invalidLink = document.getElementById("invalidLink");
  const intro = document.getElementById("intro");

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `auth-message show ${type}`;
  }

  // Recovery tokens arrive in the URL fragment (implicit flow) or, less commonly,
  // as query parameters. Read both so the page works across Supabase link formats.
  function readRecovery() {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const pick = (key) => hash.get(key) || query.get(key);
    return {
      accessToken: pick("access_token"),
      refreshToken: pick("refresh_token"),
      type: pick("type"),
      tokenHash: pick("token_hash")
    };
  }

  const recovery = readRecovery();
  const isRecovery = recovery.type === "recovery" && Boolean(recovery.accessToken || recovery.tokenHash);

  if (!isRecovery) {
    if (intro) intro.hidden = true;
    if (form) form.hidden = true;
    if (invalidLink) invalidLink.hidden = false;
    return;
  }

  // Valid recovery link: show the form and strip the tokens from the address bar.
  if (form) form.hidden = false;
  if (invalidLink) invalidLink.hidden = true;
  try {
    window.history.replaceState(null, "", window.location.pathname);
  } catch (e) { /* ignore */ }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const np = document.getElementById("newPassword").value;
    const cp = document.getElementById("confirmPassword").value;
    if (np.length < 8) { showMessage("كلمة المرور يجب أن تكون 8 أحرف على الأقل.", "error"); return; }
    if (np !== cp) { showMessage("كلمتا المرور غير متطابقتين.", "error"); return; }

    submitBtn.disabled = true;
    submitBtn.textContent = "جاري الحفظ…";
    try {
      const res = await fetch(`${API_BASE}/auth/reset-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${recovery.accessToken || ""}`
        },
        body: JSON.stringify({ new_password: np })
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.message || "تعذر تعيين كلمة المرور، حاول مجددًا.");
      showMessage("تم تعيين كلمة المرور بنجاح، جاري التحويل لتسجيل الدخول…", "success");
      window.setTimeout(() => { window.location.href = "/store/login.html"; }, 1800);
    } catch (error) {
      showMessage(error.message || "تعذر تعيين كلمة المرور، حاول مجددًا.", "error");
      submitBtn.disabled = false;
      submitBtn.textContent = "حفظ كلمة المرور";
    }
  });
})();
