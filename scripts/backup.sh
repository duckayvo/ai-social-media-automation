#!/usr/bin/env bash
# Sao lưu production: PostgreSQL (pg_dump) + media MinIO (tar) + checksum.
# Dùng: bash scripts/backup.sh [thư-mục-lưu]   (mặc định ./backups)
# Giữ bản sao lưu 14 ngày. Hãy đồng bộ thư mục backups ra ngoài VPS
# (máy cá nhân / kho lưu trữ khác) — backup chỉ nằm trên VPS không cứu được
# khi mất VPS.
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
BACKUP_DIR="${1:-./backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
set -a; # đọc POSTGRES_USER/DB từ env production
# shellcheck disable=SC1091
source .env.production
set +a
echo "[backup] PostgreSQL..."
$COMPOSE exec -T postgres pg_dump -U "${POSTGRES_USER:-ai_social}" -Fc "${POSTGRES_DB:-ai_social}" \
  > "$BACKUP_DIR/db-$STAMP.dump"
echo "[backup] Media MinIO..."
$COMPOSE exec -T minio tar czf - -C /data . > "$BACKUP_DIR/media-$STAMP.tar.gz"
( cd "$BACKUP_DIR" && sha256sum "db-$STAMP.dump" "media-$STAMP.tar.gz" > "sha256-$STAMP.txt" )
echo "[backup] Xoá bản cũ hơn 14 ngày..."
find "$BACKUP_DIR" -type f \( -name 'db-*.dump' -o -name 'media-*.tar.gz' -o -name 'sha256-*.txt' \) -mtime +14 -delete
echo "[backup] Xong: $BACKUP_DIR/db-$STAMP.dump + media-$STAMP.tar.gz"
echo "[backup] LƯU Ý: TOKEN_ENCRYPTION_KEY trong .env.production phải được lưu riêng ở trình quản lý mật khẩu."
