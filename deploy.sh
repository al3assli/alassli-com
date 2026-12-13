# نشر موقع alassli.com على استضافة IONOS عبر SSH/SFTP
#
# الاستخدام:
#   DEPLOY_HOST=access-5022107321.webspace-host.com DEPLOY_USER=su242719 DEPLOY_PATH=/home/www/public ./deploy.sh
#
# متغيرات إضافية اختيارية:
#   DEPLOY_PORT=22          منفذ SSH (الافتراضي 22)
#   DEPLOY_KEY=~/.ssh/ionos_alassli_deploy   مسار ملف مفتاح SSH الخاص
#   DEPLOY_DELETE=1         حذف الملفات القديمة غير الموجودة محليًا (تحذير: يؤثر على مجلد الهدف)
#
# سيطلب منك كلمة مرور SSH إذا لم تحدد DEPLOY_KEY.

set -euo pipefail

: "${DEPLOY_HOST:=access-5022107321.webspace-host.com}"
: "${DEPLOY_USER:=su242719}"

DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_PATH="${DEPLOY_PATH:-/home/www/public}"
if [[ -z "${DEPLOY_KEY:-}" && -f "${HOME}/.ssh/ionos_alassli_deploy" ]]; then
  DEPLOY_KEY="${HOME}/.ssh/ionos_alassli_deploy"
fi
DEPLOY_KEY="${DEPLOY_KEY:-}"

FILES=(
  index.html
  store.html
  styles.css
  main.js
  ecwid.js
  terminal.js
  contact.php
  favicon.svg
  404.html
  robots.txt
  sitemap.xml
  .htaccess
)

for f in "${FILES[@]}"; do
  [[ -f "$f" ]] || { echo "الملف غير موجود: $f" >&2; exit 1; }
done

SSH_CMD="ssh -p ${DEPLOY_PORT} -o StrictHostKeyChecking=accept-new"
if [[ -n "$DEPLOY_KEY" ]]; then
  SSH_CMD+=" -i ${DEPLOY_KEY}"
fi

ARGS=(-az --human-readable --itemize-changes -e "$SSH_CMD")

if [[ "${DEPLOY_DELETE:-0}" == "1" ]]; then
  echo "تنبيه: سيتم حذف أي ملف في مجلد الهدف غير موجود ضمن ملفات الموقع."
  ARGS+=(--delete)
fi

TARGET="${DEPLOY_USER}@${DEPLOY_HOST}:${DEPLOY_PATH%/}/"

echo "جارٍ النشر إلى ${TARGET} ..."
rsync "${ARGS[@]}" -- "${FILES[@]}" "$TARGET"

echo "تم النشر. افتح https://www.alassli.com للتحقق."
