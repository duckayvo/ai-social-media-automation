#!/usr/bin/env bash
# Khôi phục production từ bản sao lưu. CẢNH BÁO: ghi đè dữ liệu hiện tại.
# Dùng: bash scripts/restore.sh backups/db-YYYYMMDD-HHMMSS.dump backups/media-YYYYMMDD-HHMMSS.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
DB_FILE="${1:-}"; MEDIA_FILE="${2:-}"
if [ -z "$DB_FILE" ] || [ ! -f "$DB_FILE" ]; then
  echo "Thiếu file dump DB. Ví dụ: bash scripts/restore.sh backups/db-20261223-120000.dump backups/media-20261223-120000.tar.gz" >&2
  exit 1
fi
echo "SẮP GHI ĐÈ cơ sở dữ liệu production bằng: $DB_FILE"
[ -n "$MEDIA_FILE" ] && echo "Và ghi đè media MinIO bằng: $MEDIA_FILE"
printf 'Gõ đúng chữ RESTORE rồi Enter để tiếp tục: '
read -r CONFIRM
if [ "$CONFIRM" != "RESTORE" ]; then echo "Đã huỷ, không thay đổi gì."; exit 1; fi
set -a
# shellcheck disable=SC1091
source .env.production
set +a
echo "[restore] Dừng backend/worker/frontend (giữ postgres/redis/minio)..."
$COMPOSE stop backend worker frontend || true
echo "[restore] Khôi phục PostgreSQL..."
$COMPOSE exec -T postgres pg_restore -U "${POSTGRES_USER:-ai_social}" -d "${POSTGRES_DB:-ai_social}" \
  --clean --if-exists < "$DB_FILE"
if [ -n "$MEDIA_FILE" ] && [ -f "$MEDIA_FILE" ]; then
  echo "[restore] Khôi phục media MinIO..."
  $COMPOSE exec -T minio sh -c 'rm -rf /data/* /data/.[!.]* 2>/dev/null; tar xzf - -C /data' < "$MEDIA_FILE"
fi
echo "[restore] Chạy migration để khớp phiên bản code..."
$COMPOSE --profile tools run --rm migrate
echo "[restore] Khởi động lại toàn bộ..."
$COMPOSE up -d
echo "[restore] Xong. Kiểm tra: curl https://\$DOMAIN/api/health và đăng nhập thử."
