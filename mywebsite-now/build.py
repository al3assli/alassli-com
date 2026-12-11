#!/usr/bin/env python3
"""
يبني نسخة قابلة للصق في وحدة HTML في IONOS MyWebsite Now.

يقرأ styles.css و index.html من مجلد المشروع الأصل، ويعزل كل الأنماط
داخل #alassli-site حتى لا تتأثر قوالب MyWebsite Now.

الاستخدام:
    python3 mywebsite-now/build.py

المخرجات:
    mywebsite-now/alassli-embed.html   نسخة واحدة كاملة (الأسهل)
    mywebsite-now/alassli-head.html    الأنماط فقط (Custom Head Code)
    mywebsite-now/alassli-body.html    المحتوى والسكربت فقط (HTML Module)
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent

WRAPPER = "#alassli-site"
FONT_IMPORT = (
    '@import url("https://fonts.googleapis.com/css2?'
    "family=IBM+Plex+Sans+Arabic:wght@300;400;500;600"
    "&family=Readex+Pro:wght@400..700&display=swap\");"
)


# --------------------------------------------------------------------------
# تحليل CSS
# --------------------------------------------------------------------------


def parse_blocks(css: str):
    """يعيد قائمة (prelude, body) لكل قاعدة أو at-rule في المستوى الأعلى."""
    blocks = []
    i, n = 0, len(css)

    while i < n:
        start = i
        j = i

        while j < n and css[j] not in "{;}":
            if css.startswith("/*", j):
                end = css.find("*/", j + 2)
                j = n if end == -1 else end + 2
            elif css[j] in "\"'":
                quote = css[j]
                j += 1
                while j < n and css[j] != quote:
                    if css[j] == "\\":
                        j += 1
                    j += 1
                j += 1
            else:
                j += 1

        if j >= n:
            break

        if css[j] in ";}":
            i = j + 1
            continue

        prelude = re.sub(r"/\*.*?\*/", "", css[start:j], flags=re.S).strip()

        depth = 1
        k = j + 1
        while k < n and depth:
            if css.startswith("/*", k):
                end = css.find("*/", k + 2)
                k = n if end == -1 else end + 2
                continue
            if css[k] in "\"'":
                quote = css[k]
                k += 1
                while k < n and css[k] != quote:
                    if css[k] == "\\":
                        k += 1
                    k += 1
                k += 1
                continue
            if css[k] == "{":
                depth += 1
            elif css[k] == "}":
                depth -= 1
            k += 1

        blocks.append((prelude, css[j + 1 : k - 1]))
        i = k

    return blocks


def split_selectors(selector: str):
    """يقسم قائمة المحددات عند الفواصل خارج الأقواس."""
    parts, current, depth = [], "", 0

    for char in selector:
        if char in "([":
            depth += 1
        elif char in ")]":
            depth -= 1

        if char == "," and depth == 0:
            parts.append(current)
            current = ""
        else:
            current += char

    parts.append(current)
    return [part.strip() for part in parts if part.strip()]


def prefix_selector(selector: str) -> str:
    selector = selector.strip()

    if selector in {":root", "html", "body"}:
        return WRAPPER

    if selector == "*":
        return f"{WRAPPER} *"

    # هذه المحددات تُلصق بالغلاف نفسه لا بأبنائه.
    if selector.startswith(".js") or selector.startswith("[data-theme"):
        return f"{WRAPPER}{selector}"

    if selector.startswith("::selection"):
        return f"{WRAPPER} ::selection, {WRAPPER}::selection"

    if selector == ":focus-visible":
        return f"{WRAPPER} :focus-visible, {WRAPPER}:focus-visible"

    return f"{WRAPPER} {selector}"


def transform_css(css: str) -> str:
    chunks = []

    for prelude, body in parse_blocks(css):
        prelude = prelude.strip()
        if not prelude:
            continue

        if prelude.startswith("@keyframes"):
            name = prelude.split()[1]
            chunks.append(f"@keyframes alassli-{name}{{{body}}}")
            continue

        if prelude.startswith(("@media", "@supports", "@layer", "@container")):
            chunks.append(f"{prelude}{{{transform_css(body)}}}")
            continue

        if prelude.startswith("@"):
            chunks.append(f"{prelude}{{{body}}}")
            continue

        body = re.sub(r"animation(-name)?:\s*float\b", r"animation\1: alassli-float", body)
        selectors = [prefix_selector(item) for item in split_selectors(prelude)]
        chunks.append(",".join(selectors) + "{" + body + "}")

    return "\n".join(chunks)


# --------------------------------------------------------------------------
# تجهيز المحتوى
# --------------------------------------------------------------------------


def extract_main(document: str) -> str:
    match = re.search(r'<main id="main">(.*?)</main>', document, re.S)
    if not match:
        raise SystemExit("لم أجد <main id=\"main\"> في index.html")
    return match.group(1).strip()


def clean_content(content: str) -> str:
    # الرابط إلى صفحة store.html غير موجودة داخل MyWebsite Now.
    content = re.sub(
        r'\s*<p class="store-note reveal">تفضّل الشراء أونلاين\؟.*?</p>',
        "",
        content,
        flags=re.S,
    )

    # <main> الخاص بالموقع الأصلي قد يتعارض مع <main> في القالب.
    content = content.replace(
        '<main id="main">', '<div class="alassli-main" role="region" aria-label="محتوى العسلي">'
    )
    content = content.replace("</main>", "</div>")

    return content.strip()


REVEAL_SCRIPT = """
<script>
(function () {
  "use strict";

  var root = document.getElementById("alassli-site");
  if (!root) return;

  var reveals = root.querySelectorAll(".reveal");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (reduce || !("IntersectionObserver" in window)) {
    Array.prototype.forEach.call(reveals, function (el) {
      el.classList.add("in");
    });
    return;
  }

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

  window.setTimeout(function () {
    Array.prototype.forEach.call(reveals, function (el) {
      if (el.getBoundingClientRect().top < window.innerHeight + 120) {
        el.classList.add("in");
      }
    });
  }, 1200);
})();
</script>
"""


def build_body(content: str) -> str:
    # تفعيل أنماط الظهور قبل تحليل بقية المحتوى (يمنع وميض العناصر).
    boot = (
        "<script>"
        '(function(){var el=document.getElementById("alassli-site");'
        'if(el){el.classList.add("js");}})();'
        "</script>"
    )

    return (
        '<div id="alassli-site" data-theme="light" dir="rtl" lang="ar">\n'
        f"{boot}\n"
        f"{content}\n"
        "</div>\n"
        f"{REVEAL_SCRIPT}"
    )


def build_style(scoped_css: str) -> str:
    extra = """
/* عزل عن أنماط قالب MyWebsite Now */
#alassli-site {
  isolation: isolate;
}

#alassli-site :where(h1, h2, h3, h4, h5, h6, p, li, span, a, button, strong, em) {
  color: inherit;
  font-family: inherit;
  line-height: inherit;
}

#alassli-site :where(section) {
  background: transparent;
}

#alassli-site section[id] {
  scroll-margin-block-start: 24px;
}

#alassli-site .alassli-main {
  display: block;
}
"""
    return f"<style>\n{FONT_IMPORT}\n{scoped_css}\n{extra}</style>"


def main() -> None:
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    document = (ROOT / "index.html").read_text(encoding="utf-8")

    scoped_css = transform_css(css)
    body = build_body(clean_content(extract_main(document)))
    style = build_style(scoped_css)

    OUT.mkdir(exist_ok=True)

    (OUT / "alassli-embed.html").write_text(
        "<!-- العسلي: الصق هذا الملف كاملًا داخل وحدة HTML في MyWebsite Now -->\n"
        f"{style}\n{body}\n",
        encoding="utf-8",
    )
    (OUT / "alassli-head.html").write_text(
        "<!-- العسلي: الصق هذا في Settings > Custom Head Code -->\n"
        f"{style}\n",
        encoding="utf-8",
    )
    (OUT / "alassli-body.html").write_text(
        "<!-- العسلي: الصق هذا داخل وحدة HTML في الصفحة -->\n"
        f"{body}\n",
        encoding="utf-8",
    )
    (OUT / "alassli-scoped.css").write_text(scoped_css + "\n", encoding="utf-8")

    print("تم إنشاء:")
    for name in ("alassli-embed.html", "alassli-head.html", "alassli-body.html", "alassli-scoped.css"):
        path = OUT / name
        print(f"  {path.relative_to(ROOT)}  ({path.stat().st_size:,} بايت)")


if __name__ == "__main__":
    main()
