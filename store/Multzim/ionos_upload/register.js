/* alassli — منطق تسجيل الحسابات مع الباقات والمستندات */
(function () {
  "use strict";

  const API_BASE = "https://api.alassli.com/api/v1";

  const form = document.getElementById("registerForm");
  const steps = document.querySelectorAll(".form-step");
  const roleInputs = document.querySelectorAll('input[name="role"]');
  const roleCards = document.querySelectorAll(".role-card");
  let currentStep = 1;
  let formData = {
    role: "",
    full_name: "",
    email: "",
    phone: "",
    password: "",
    documents: {},
    package_id: ""
  };

  // بيانات الباقات (يمكن جلبها من API لاحقاً)
  const packages = {
    customer: [
      { id: "customer-free", name: "باقة عملاء مجانية", price: "مجاناً", interval: "لدائماً", features: ["تصفح المنتجات", "إضافة للسلة", "طلب الشراء"], max_products: 0, max_services: 0 }
    ],
    vendor: [
      { id: "vendor-starter", name: "باقة تاجر مبتدئ", price: "99", interval: "ريال/شهر", features: ["حتى 50 منتج", "إدارة الطلبات", "تقرير مبيعات أساسي"], max_products: 50, max_services: 10 },
      { id: "vendor-pro", name: "باقة تاجر محترف", price: "299", interval: "ريال/شهر", features: ["منتجات غير محدودة", "إدارة المخزون", "تقارير متقدمة", "دعم أولوي"], max_products: 0, max_services: 0 }
    ],
    developer: [
      { id: "developer-starter", name: "باقة مطور مبتدئ", price: "49", interval: "ريال/شهر", features: ["إثبات تطور واحد", "ملف أعمال", "وصول إلى API تقني"], max_products: 0, max_services: 0 },
      { id: "developer-pro", name: "باقة مطور محترف", price: "149", interval: "ريال/شهر", features: ["إثباتات غير محدودة", "فريق المطورين", "وصول كامل API", "دعم مخصص"], max_products: 0, max_services: 0 }
    ]
  };

  // === الخطوة 1: اختيار النوع ===
  roleCards.forEach(card => {
    card.addEventListener("click", () => {
      const role = card.dataset.role;
      roleInputs.forEach(r => r.checked = r.value === role);
      roleCards.forEach(c => c.classList.remove("selected"));
      card.classList.add("selected");
      formData.role = role;
      document.getElementById("nextStep1").disabled = false;
    });
  });

  document.getElementById("nextStep1").addEventListener("click", () => goToStep(2));

  // === الخطوة 2: البيانات الشخصية ===
  const inputsStep2 = ["full_name", "email", "phone", "password", "confirm_password"];
  inputsStep2.forEach(name => {
    const input = document.querySelector(`input[name="${name}"]`);
    input.addEventListener("input", () => validateStep2());
  });

  function validateStep2() {
    const full = document.querySelector('input[name="full_name"]').value.trim();
    const email = document.querySelector('input[name="email"]').value.trim();
    const pass = document.querySelector('input[name="password"]').value;
    const confirm = document.querySelector('input[name="confirm_password"]').value;
    const valid = full && email && pass && confirm && pass === confirm && pass.length >= 8;
    document.getElementById("nextStep2").disabled = !valid;
  }

  document.getElementById("nextStep2").addEventListener("click", () => {
    formData.full_name = document.querySelector('input[name="full_name"]').value;
    formData.email = document.querySelector('input[name="email"]').value;
    formData.phone = document.querySelector('input[name="phone"]').value;
    formData.password = document.querySelector('input[name="password"]').value;
    goToStep(3);
  });

  document.getElementById("prevStep2").addEventListener("click", () => goToStep(1));

  // === الخطوة 3: المستندات ===
  const step3Title = document.getElementById("step3Title");
  const step3Desc = document.getElementById("step3Desc");
  const docCommercial = document.getElementById("docCommercial");
  const docFreelance = document.getElementById("docFreelance");
  const docDeveloper = document.getElementById("docDeveloper");
  const docInputs = {
    commercial_register: document.querySelector('input[name="commercial_register"]'),
    freelance_document: document.querySelector('input[name="freelance_document"]'),
    developer_proof: document.querySelector('input[name="developer_proof"]'),
    id_card: document.querySelector('input[name="id_card"]')
  };

  function updateStep3UI() {
    const role = formData.role;
    if (role === "vendor") {
      step3Title.textContent = "مستندات التاجر";
      step3Desc.textContent = "يرجى رفع سجل تجاري ووثيقة العمل الحر";
      docCommercial.style.display = "block";
      docFreelance.style.display = "block";
      docDeveloper.style.display = "none";
    } else if (role === "developer") {
      step3Title.textContent = "إثبات المطور";
      step3Desc.textContent = "يرجى رفع إثبات الخبرة أو التطور التقني";
      docCommercial.style.display = "none";
      docFreelance.style.display = "none";
      docDeveloper.style.display = "block";
    } else {
      step3Title.textContent = "المستندات المطلوبة";
      step3Desc.textContent = "يرجى رفع بطاقة الهوية فقط";
      docCommercial.style.display = "none";
      docFreelance.style.display = "none";
      docDeveloper.style.display = "none";
    }
    validateStep3();
  }

  Object.values(docInputs).forEach(input => {
    input.addEventListener("change", validateStep3);
  });

  function validateStep3() {
    const idCard = docInputs.id_card.files.length > 0;
    let docsOk = true;

    if (formData.role === "vendor") {
      docsOk = docInputs.commercial_register.files.length > 0 && docInputs.freelance_document.files.length > 0;
    }
    if (formData.role === "developer") {
      docsOk = docInputs.developer_proof.files.length > 0;
    }

    const valid = idCard && docsOk;
    document.getElementById("nextStep3").disabled = !valid;
  }

  document.getElementById("nextStep3").addEventListener("click", () => {
    // تخزين الملفات
    Object.entries(docInputs).forEach(([key, input]) => {
      if (input.files.length > 0) formData.documents[key] = input.files[0];
    });
    goToStep(4);
  });

  document.getElementById("prevStep3").addEventListener("click", () => goToStep(2));

  // تحديث واجهة الخطوة 3 عند الدخول
  const observer = new MutationObserver(() => {
    if (document.getElementById("step3").classList.contains("active")) {
      updateStep3UI();
    }
  });
  observer.observe(document.getElementById("step3"), { attributes: true, attributeFilter: ["class"] });

  // === الخطوة 4: الباقات ===
  const packageGrid = document.getElementById("packageGrid");
  const step4Title = document.getElementById("step4Title");

  function renderPackages() {
    const pkgs = packages[formData.role] || packages.customer;
    step4Title.textContent = formData.role === "customer" ? "باقة العملاء" : `اختر الباقة المناسبة لـ ${formData.role === "vendor" ? "التاجر" : "المطور"}`;
    packageGrid.innerHTML = pkgs.map(p => `
      <div class="package-card" data-id="${p.id}">
        <div class="package-name">${p.name}</div>
        <div class="package-price">${p.price} ${p.interval}</div>
        <div class="package-desc">${p.features.join("، ")}</div>
        <ul class="package-features">
          ${p.features.map(f => `<li>${f}</li>`).join("")}
        </ul>
      </div>
    `).join("");

    document.querySelectorAll(".package-card").forEach(card => {
      card.addEventListener("click", () => {
        document.querySelectorAll(".package-card").forEach(c => c.classList.remove("selected"));
        card.classList.add("selected");
        formData.package_id = card.dataset.id;
        document.getElementById("nextStep4").disabled = false;
      });
    });
  }

  document.getElementById("nextStep4").addEventListener("click", () => goToStep(5));
  document.getElementById("prevStep4").addEventListener("click", () => goToStep(3));

  // === الخطوة 5: المراجعة ===
  const reviewSummary = document.getElementById("reviewSummary");

  function renderReview() {
    const roleLabels = { customer: "عميل", vendor: "تاجر / بائع", developer: "مطور" };
    reviewSummary.innerHTML = `
      <div class="review-item"><span class="review-label">نوع الحساب:</span><span class="review-value">${roleLabels[formData.role]}</span></div>
      <div class="review-item"><span class="review-label">الاسم الكامل:</span><span class="review-value">${formData.full_name}</span></div>
      <div class="review-item"><span class="review-label">البريد الإلكتروني:</span><span class="review-value">${formData.email}</span></div>
      <div class="review-item"><span class="review-label">الجوال:</span><span class="review-value">${formData.phone || "غير محدد"}</span></div>
      <div class="review-item"><span class="review-label">الباقة:</span><span class="review-value">${formData.package_id || "مجانية"}</span></div>
      <div class="review-item"><span class="review-label">المستندات:</span><span class="review-value">${Object.keys(formData.documents).length} ملف مرفق</span></div>
    `;
  }

  document.getElementById("nextStep5").addEventListener("click", () => goToStep(6));
  document.getElementById("prevStep5").addEventListener("click", () => goToStep(4));

  // === إرسال النموذج ===
  form.addEventListener("submit", async (e) => {
    e.preventData();
    e.preventDefault();

    const btn = form.querySelector('button[type="submit"]');
    const originalText = btn.textContent;
    btn.textContent = "جاري الإرسال...";
    btn.disabled = true;

    try {
      // إرسال طلب التسجيل
      const regRes = await fetch(`${API_BASE}/registration_requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email,
          full_name: formData.full_name,
          phone: formData.phone,
          role: formData.role,
          package_id: formData.package_id || null
        })
      });

      if (!regRes.ok) throw new Error("فشل في إرسال طلب التسجيل");

      const regData = await regRes.json();

      // رفع المستندات (إذا كان هناك ملفات)
      if (Object.keys(formData.documents).length > 0 && regData?.id) {
        const formDoc = new FormData();
        Object.entries(formData.documents).forEach(([key, file]) => {
          formDoc.append("file", file);
          formDoc.append("document_type", key);
          formDoc.append("registration_id", regData.id);
        });

        await fetch(`${API_BASE}/kyc_documents`, {
          method: "POST",
          body: formDoc
          // لا نضبط Content-Type لأن FormData يضبطه تلقائياً
        });
      }

      goToStep(6);
    } catch (err) {
      console.error(err);
      alert("حدث خطأ أثناء إرسال الطلب. يرجى المحاولة لاحقاً.");
      btn.textContent = originalText;
      btn.disabled = false;
    }
  });

  // === دوال التنقل ===
  function goToStep(step) {
    steps.forEach(s => s.classList.remove("active"));
    document.getElementById(`step${step}`).classList.add("active");
    currentStep = step;

    if (step === 4) renderPackages();
    if (step === 5) renderReview();

    window.scrollTo(0, 0);
  }

  //初始
  document.getElementById("nextStep1").disabled = true;
})();