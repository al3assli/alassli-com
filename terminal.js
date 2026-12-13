/* ==========================================================================
   alassli.com — Terminal تفاعلي (Live Terminal Component)
   ========================================================================== */

(function () {
  "use strict";

  // أي أمر يُكتب في التيرمنال يفتح واجهة المتجر العام
  const STORE_URL = "/shop";

  // ── بيانات الأوامر والأدوات ─────────────────────────────────────────────
  const COMMANDS = {
    help: {
      desc: "عرض قائمة الأوامر المتاحة",
      usage: "help [command]",
      run: (args) => {
        if (args[0] && COMMANDS[args[0]]) {
          return formatCommandHelp(args[0]);
        }
        return Object.entries(COMMANDS).map(([name, cmd]) =>
          `  ${name.padEnd(14)} ${cmd.desc}`
        ).join("\n") + "\n\nاكتب 'help <command>' للتفاصيل.";
      }
    },
    ls: {
      desc: "عرض محتويات المجلد الحالي",
      usage: "ls [-la] [path]",
      run: () => {
        const files = [
          { name: "index.html", size: "17K", time: "Dec 12 05:30", type: "file" },
          { name: "styles.css", size: "22K", time: "Dec 12 05:15", type: "file" },
          { name: "main.js", size: "15K", time: "Dec 12 05:15", type: "file" },
          { name: "ecwid.js", size: "4.5K", time: "Dec 11 18:59", type: "file" },
          { name: "store.html", size: "6.2K", time: "Dec 11 18:56", type: "file" },
          { name: "terminal.js", size: "18K", time: "Dec 12 06:00", type: "file" },
          { name: "deploy.sh", size: "1.7K", time: "Dec 11 18:57", type: "file" },
          { name: "README.md", size: "6.4K", time: "Dec 11 18:57", type: "file" },
          { name: "public/", size: "-", time: "Dec 12 05:30", type: "dir" },
          { name: "mywebsite-now/", size: "-", time: "Dec 11 18:58", type: "dir" },
          { name: ".github/", size: "-", time: "Dec 12 05:45", type: "dir" },
        ];
        return files.map(f =>
          `${f.type === "dir" ? "📁" : "📄"} ${f.name.padEnd(20)} ${f.size.padStart(6)} ${f.time}`
        ).join("\n");
      }
    },
    cat: {
      desc: "عرض محتوى ملف",
      usage: "cat <file>",
      run: (args) => {
        const file = args[0];
        if (!file) return "خطأ: حدد اسم ملف. الاستخدام: cat <file>";
        const contents = {
          "package.json": `{
  "name": "alassli-com",
  "version": "1.0.0",
  "description": "موقع العسلي — واجهات وتطوير",
  "scripts": {
    "dev": "python3 -m http.server 8000",
    "deploy": "./deploy.sh"
  },
  "keywords": ["arabic", "rtl", "portfolio", "ecwid"],
  "author": "العسلي <contact@alassli.com>",
  "license": "MIT"
}`,
          "README.md": `# العسلي — موقع شخصي\n\nموقع عربي RTL مع متجر Ecwid مدمج.\n\n## التقنيات\n- HTML5 / CSS3 / Vanilla JS\n- Ecwid للشراء المباشر\n- Deploy Now للنشر التلقائي\n\n## التشغيل المحلي\n\`\`\`bash\npython3 -m http.server 8000\n\`\`\``,
          "deploy.sh": `#!/bin/bash\n# نشر على IONOS عبر SFTP\nexport DEPLOY_HOST="access-5022107321.webspace-host.com"\nexport DEPLOY_USER="su21252"\nexport DEPLOY_PATH="/public"\nexport DEPLOY_PORT="22"\nrsync -avz --delete ./public/ \$DEPLOY_USER@\$DEPLOY_HOST:\$DEPLOY_PATH/`,
          "ecwid.js": `window.ALASSLI_ECWID = {\n  storeId: "",\n  products: { landing: 0, website: 0, uiux: 0 }\n};\n// تحميل متجر Ecwid ديناميكياً وربط أزرار الخدمات بمنتجات المتجر`,
        };
        if (contents[file]) return contents[file];
        return `خطأ: الملف '${file}' غير موجود. جرب: ls`;
      }
    },
    git: {
      desc: "أوامر Git الشائعة",
      usage: "git <status|log|diff|push>",
      run: (args) => {
        const sub = args[0];
        const actions = {
          status: `On branch main\nYour branch is up to date with 'origin/main'.\n\nChanges not staged for commit:\n  modified:   index.html\n  modified:   main.js\n  modified:   styles.css\n  new file:   terminal.js\n\nno changes added to commit (use "git add" and/or "git commit -a")`,
          log: `commit 9200622 (HEAD -> main, origin/main)\nAuthor: A-M-P-7 <alassli_750@outlook.com>\nDate:   Sat Dec 12 05:45:00 2026 +0300\n\n    remove broken deploy workflow\n\ncommit cb341ef\nAuthor: A-M-P-7 <alassli_750@outlook.com>\nDate:   Sat Dec 12 02:00:00 2026 +0300\n\n    Initial: Arabic RTL site with Ecwid store`,
          diff: `diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -110,7 +110,7 @@\n         <div class="hero-art reveal" aria-hidden="true">\n-          <span class="orb orb-a"></span>\n-          <span class="orb orb-b"></span>\n-          <div class="art-grid"></div>\n+          <canvas id="tech-bg" aria-hidden="true"></canvas>\n           <div class="art-card">`,
          push: `Enumerating objects: 7, done.\nCounting objects: 100% (7/7), done.\nDelta compression using up to 8 threads\nCompressing objects: 100% (4/4), done.\nWriting objects: 100% (4/4), 3.2 KiB | 1.6 MiB/s, done.\nTotal 4 (delta 2), reused 0 (delta 0), pack-reused 0\nremote: Resolving deltas: 100% (2/2), completed with 2 local objects.\nTo https://github.com/A-M-P-7/alassli-com.git\n   97d0319..9200622  main -> main`,
        };
        return actions[sub] || `أوامر Git الفرعية:\n  git status   - حالة المستودع\n  git log      - سجل الالتزامات\n  git diff     - الفروقات\n  git push     - رفع للتخزين البعيد`;
      }
    },
    deploy: {
      desc: "محاكاة عملية النشر على IONOS",
      usage: "deploy [--dry-run]",
      run: (args) => {
        const dry = args[0] === "--dry-run";
        const lines = [
          dry ? "🔍 DRY RUN - محاكاة فقط" : "🚀 بدء النشر على IONOS Deploy Now...",
          "📦 بناء الموقع الثابت...",
          "  ✓ HTML/CSS/JS جاهز (لا بناء مطلوب)",
          "📤 رفع الملفات عبر SFTP...",
          `  Host: access-5022107321.webspace-host.com`,
          `  User: su21252`,
          `  Path: /public`,
          "  ✓ index.html (17K)",
          "  ✓ styles.css (22K)",
          "  ✓ main.js (15K)",
          "  ✓ terminal.js (18K)",
          "  ✓ ecwid.js (4.5K)",
          "  ✓ store.html (6.2K)",
          "🔗 ربط النطاق alassli.com...",
          "  ✓ A record → 74.208.236.30",
          "  ✓ CNAME www → alassli-com-xxxx.ionos.space",
          "🔐 إصدار شهادة SSL (Let's Encrypt)...",
          "  ✓ صادرة وسارية",
          dry ? "\n🎉 محاكاة مكتملة! (لم يتم النشر فعلياً)" : "\n🎉 النشر مكتمل! الموقع مباشر على https://alassli.com",
        ];
        return lines.join("\n");
      }
    },
    ecwid: {
      desc: "إدارة متجر Ecwid المدمج",
      usage: "ecwid <status|config|products|test>",
      run: (args) => {
        const sub = args[0];
        const actions = {
          status: `📦 حالة متجر Ecwid:\n  Store ID: غير مضبوط (أضفه في ecwid.js)\n  المنتجات المرتبطة: 0/3\n  صفحة المتجر: store.html ✓\n  التحميل: كسول (lazy load) ✓`,
          config: `⚙️ إعدادات Ecwid الحالية:\n  storeId: ""\n  products: { landing: 0, website: 0, uiux: 0 }\n\nلتفعيل المتجر:\n  1. انسخ Store ID من لوحة Ecwid\n  2. عدّل ecwid.js: storeId: "12345678"\n  3. أضف Product IDs للخدمات الثلاث\n  4. شغّل: deploy`,
          products: `🛍️ المنتجات المرتبطة بالخدمات:\n  1. صفحة هبوط (landing)     → Product ID: غير مضبوط\n  2. موقع تعريفي (website)   → Product ID: غير مضبوط\n  3. تصميم UI/UX (uiux)       → Product ID: غير مضبوط\n\nعند إضافة Product IDs، أزرار "اطلب الخدمة" تتحول لروابط منتجات المتجر.`,
          test: `🧪 اختبار المتجر:\n  محلياً: python3 -m http.server 8000\n  افتح: http://localhost:8000/store.html\n  متوقع: "المتجر يفتح قريباً" (حتى تضيف storeId)\n  مع storeId: يظهر متجر Ecwid داخل #ecwid-store`,
        };
        return actions[sub] || `أوامر Ecwid الفرعية:\n  ecwid status   - حالة المتجر\n  ecwid config   - إعدادات التفعيل\n  ecwid products - المنتجات المرتبطة\n  ecwid test     - اختبار محلي`;
      }
    },
    tools: {
      desc: "شرح الأدوات المستخدمة في المشروع",
      usage: "tools [tool-name]",
      run: (args) => {
        const tool = args[0];
        const toolsList = {
          "deploy-now": `🚀 IONOS Deploy Now
  النشر التلقائي من GitHub.
  - يربط المستودع عبر GitHub App (OAuth)
  - يكتشف Static Site تلقائياً
  - ينشر عند كل git push
  - SSL مجاني (Let's Encrypt)
  - CDN عالمي
  - Preview deployments للفرعين`,
          ecwid: `🛒 Ecwid E-commerce
  متجر مدمج في الموقع الثابت.
  - تحميل كسول (lazy load) — لا يبطئ الصفحة الرئيسية
  - Store ID + Product IDs في ecwid.js
  - أزرار الخدمات تتحول لروابط منتجات
  - يدعم Arabic RTL، العملة ريال سعودي`,
          mcp: `🔌 Model Context Protocol (MCP)
  يربط LLM بأدوات IONOS الحقيقية.
  - خادم: https://mcp.ionos.com/mcp
  - أدوات: DNS، Web Hosting، Domains، VPS
  - مصادقة: Bearer Token
  - يستخدم في: أتمتة، استعلامات، إدارة`,
          git: `📚 Git + GitHub
  تحكم بالإصدارات + CI/CD.
  - المستودع: github.com/A-M-P-7/alassli-com
  - الفرع الرئيسي: main
  - النشر التلقائي عبر Deploy Now webhook
  - لا workflow يدوي مطلوب`,
          terminal: `💻 هذا التيرمنال التفاعلي
  مكون ويب بحت (Vanilla JS).
  - يحاكي أوامر Unix مألوفة
  - يدعم: help, ls, cat, git, deploy, ecwid, tools
  - تاريخ الأوامر (↑/↓)
  - إكمال تلقائي (Tab)
  - قابل للتوسعة بأوامر جديدة`,
        };
        if (tool && toolsList[tool]) return toolsList[tool];
        return Object.entries(toolsList).map(([name, desc]) =>
          `  ${name.padEnd(12)} ${desc.split("\n")[0]}`
        ).join("\n") + "\n\nاكتب 'tools <name>' للتفاصيل.";
      }
    },
    clear: {
      desc: "مسح الشاشة",
      usage: "clear",
      run: () => "__CLEAR__",
    },
    history: {
      desc: "عرض تاريخ الأوامر",
      usage: "history",
      run: (args, term) => term.history.slice(-20).map((c, i) => `${(i + 1).toString().padStart(3)}  ${c}`).join("\n") || "لا يوجد تاريخ",
    },
    whoami: {
      desc: "معلومات المستخدم الحالي",
      usage: "whoami",
      run: () => "المستخدم: العسلي (alassli)\nالبريد: contact@alassli.com\nالدور: مصمم واجهات + مطوّر أمامي\nالموقع: https://alassli.com",
    },
    date: {
      desc: "عرض التاريخ والوقت",
      usage: "date",
      run: () => new Date().toLocaleString("ar-SA", { timeZone: "Asia/Riyadh" }),
    },
    echo: {
      desc: "طباعة نص",
      usage: "echo <text>",
      run: (args) => args.join(" "),
    },
    pwd: {
      desc: "المجلد الحالي",
      usage: "pwd",
      run: () => "/home/alassli/alassli.com",
    },
  };

  function formatCommandHelp(name) {
    const cmd = COMMANDS[name];
    return `${name} — ${cmd.desc}\nالاستخدام: ${cmd.usage}`;
  }

  // ── مكون التيرمنال ─────────────────────────────────────────────────────
  class Terminal {
    constructor(container) {
      this.container = container;
      this.history = [];
      this.historyIndex = -1;
      this.currentInput = "";
      this.init();
    }

    init() {
      this.container.innerHTML = `
        <div class="terminal" role="application" aria-label="تيرمنال تفاعلي">
          <div class="terminal-header">
            <div class="terminal-dots">
              <span class="dot close"></span>
              <span class="dot minimize"></span>
              <span class="dot maximize"></span>
            </div>
            <div class="terminal-title">terminal — alassli.com</div>
          </div>
          <div class="terminal-body">
            <div class="terminal-output" id="term-output" aria-live="polite"></div>
            <div class="terminal-input-line">
              <span class="prompt" aria-hidden="true">alassli@alassli.com:~$</span>
              <input type="text" class="terminal-input" id="term-input" autocomplete="off" spellcheck="false" aria-label="أدخل أمر" />
              <span class="cursor" aria-hidden="true">█</span>
            </div>
          </div>
          <div class="terminal-hint">اكتب أي أمر ثم اضغط <kbd>Enter</kbd> للانتقال إلى المتجر</div>
        </div>
      `;

      this.outputEl = this.container.querySelector("#term-output");
      this.inputEl = this.container.querySelector("#term-input");
      this.bindEvents();
      this.printWelcome();
    }

    bindEvents() {
      this.inputEl.addEventListener("keydown", (e) => this.onKeyDown(e));
      this.inputEl.addEventListener("input", () => this.currentInput = this.inputEl.value);
      this.container.addEventListener("click", () => this.inputEl.focus());
    }

    onKeyDown(e) {
      if (e.key === "Enter") {
        e.preventDefault();
        const input = this.inputEl.value.trim();
        this.inputEl.value = "";
        this.currentInput = "";
        this.historyIndex = -1;
        if (!input) return this.printPrompt();
        this.history.unshift(input);
        this.print(`<span class="prompt">alassli@alassli.com:~$</span> ${this.escapeHtml(input)}`, "command");
        this.print("جارٍ فتح واجهة المتجر...", "info");
        setTimeout(() => this.goToStore(), 400);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.navigateHistory(-1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.navigateHistory(1);
      } else if (e.key === "Tab") {
        e.preventDefault();
        this.autoComplete();
      } else if (e.key === "Escape") {
        this.inputEl.value = "";
        this.currentInput = "";
      }
    }

    navigateHistory(dir) {
      if (!this.history.length) return;
      if (dir === -1) {
        if (this.historyIndex < this.history.length - 1) this.historyIndex++;
      } else {
        if (this.historyIndex > 0) this.historyIndex--;
        else { this.historyIndex = -1; this.inputEl.value = ""; return; }
      }
      this.inputEl.value = this.history[this.historyIndex];
      this.currentInput = this.inputEl.value;
    }

    autoComplete() {
      const cmd = this.currentInput.trim().split(" ")[0];
      const matches = Object.keys(COMMANDS).filter(c => c.startsWith(cmd));
      if (matches.length === 1) {
        this.inputEl.value = matches[0] + " ";
        this.currentInput = this.inputEl.value;
      } else if (matches.length > 1) {
        this.print(matches.join("  "), "info");
      }
    }

    execute(input) {
      if (!input) return this.printPrompt();
      this.history.unshift(input);
      if (this.history.length > 100) this.history.pop();

      this.print(`<span class="prompt">alassli@alassli.com:~$</span> ${this.escapeHtml(input)}`, "command");

      const [cmd, ...args] = input.split(/\s+/);
      const command = COMMANDS[cmd];

      if (!command) {
        this.print(`أمر غير معروف: '${cmd}'. اكتب 'help' للقائمة.`, "error");
        return this.printPrompt();
      }

      try {
        const result = command.run(args, this);
        if (result === "__CLEAR__") {
          this.outputEl.innerHTML = "";
        } else if (result !== undefined) {
          this.print(result, "output");
        }
      } catch (err) {
        this.print(`خطأ: ${err.message}`, "error");
      }
      this.printPrompt();
    }

    async goToStore() {
      let target = STORE_URL;
      try {
        const response = await fetch(STORE_URL, { method: "HEAD" });
        if (!response.ok) target = "store.html";
      } catch {
        target = "store.html";
      }
      window.location.assign(target);
    }

    printPrompt() {
      this.scrollToBottom();
      this.inputEl.focus();
    }

    print(text, type = "output") {
      const div = document.createElement("div");
      div.className = `terminal-line ${type}`;
      div.innerHTML = text.replace(/\n/g, "<br>");
      this.outputEl.appendChild(div);
      this.scrollToBottom();
    }

    printWelcome() {
      const lines = [
        `<span class="banner">`,
        `  █████╗ ██╗   ██╗████████╗ ██████╗ ██████╗ ██████╗ `,
        ` ██╔══██╗██║   ██║╚══██╔══╝██╔═══██╗██╔══██╗██╔══██╗`,
        ` ███████║██║   ██║   ██║   ██║   ██║██████╔╝██████╔╝`,
        ` ██╔══██║██║   ██║   ██║   ██║   ██║██╔══██╗██╔═══╝ `,
        ` ██║  ██║╚██████╔╝   ██║   ╚██████╔╝██║  ██║██║     `,
        ` ╚═╝  ╚═╝ ╚═════╝    ╚═╝    ╚═════╝ ╚═╝  ╚═╝╚═╝     `,
        `</span>`,
        `مرحباً بك في تيرمنال <strong>alassli.com</strong> — موقع العسلي التفاعلي.`,
        `اكتب أي أمر ثم اضغط <kbd>Enter</kbd> لأخذك إلى واجهة المتجر.`,
        ``,
      ];
      this.print(lines.join("\n"), "welcome");
      this.printPrompt();
    }

    scrollToBottom() {
      this.outputEl.scrollTop = this.outputEl.scrollHeight;
    }

    escapeHtml(text) {
      return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
    }
  }

  // ── التصدير والعرض ─────────────────────────────────────────────────────
  window.AlassliTerminal = Terminal;

  // دالة مساعدة لإضافة التيرمنال لأي حاوية
  window.mountTerminal = function (selector) {
    const container = document.querySelector(selector);
    if (container) new Terminal(container);
  };

  // تشغيل تلقائي إذا وجد عنصر [data-terminal]
  document.addEventListener("DOMContentLoaded", () => {
    const auto = document.querySelector("[data-terminal]");
    if (auto) new Terminal(auto);
  });

})();