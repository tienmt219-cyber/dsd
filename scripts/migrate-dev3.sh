#!/bin/bash
# Migration CHỈ cho dev3.db (web OD). Chỉ THÊM cột, không xoá/sửa dữ liệu.
# Chạy lặp lại nhiều lần vẫn an toàn (idempotent). Không đụng dev.db / dev2.db.
set -euo pipefail
DB="${1:-/root/dsd/dev3.db}"
[ -f "$DB" ] || { echo "Không thấy $DB"; exit 1; }

add_col() { # table column ddl
  local t="$1" c="$2" ddl="$3"
  sqlite3 "$DB" "SELECT name FROM sqlite_master WHERE type='table' AND name='$t';" | grep -qx "$t" \
    || { echo "❌ $DB không có bảng $t"; exit 1; }
  if sqlite3 "$DB" "PRAGMA table_info($t);" | cut -d'|' -f2 | grep -qx "$c"; then
    echo "✓ $t.$c đã có"
  else
    sqlite3 "$DB" "ALTER TABLE \"$t\" ADD COLUMN $ddl;"
    echo "➕ Đã thêm $t.$c"
  fi
}

add_col OdOrder maDon "\"maDon\" TEXT NOT NULL DEFAULT ''"
add_col OdOrder createdBy "\"createdBy\" TEXT NOT NULL DEFAULT ''"
add_col OdOrder datBy "\"datBy\" TEXT NOT NULL DEFAULT ''"
add_col OdOrder chiTiet "\"chiTiet\" TEXT NOT NULL DEFAULT ''"

# bảng mới (chỉ tạo nếu chưa có)
sqlite3 "$DB" 'CREATE TABLE IF NOT EXISTS "OdStaff" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "name" TEXT NOT NULL, "passHash" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT true, "createdAt" TEXT NOT NULL DEFAULT '"''"');'
sqlite3 "$DB" 'CREATE TABLE IF NOT EXISTS "OdLog" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "at" TEXT NOT NULL DEFAULT '"''"', "staff" TEXT NOT NULL DEFAULT '"''"', "action" TEXT NOT NULL DEFAULT '"''"', "orderId" INTEGER NOT NULL DEFAULT 0, "detail" TEXT NOT NULL DEFAULT '"''"');'
echo "✓ OdStaff, OdLog sẵn sàng"

# ═══ Web OD2 (của chị): dev4.db RIÊNG ═══
# Chưa có → tạo file trống, copy CẤU TRÚC bảng Od* từ dev3.db (chỉ đọc dev3, KHÔNG copy dữ liệu).
# Đã có → backup trước rồi mới thêm cột (nếu thiếu).
D4="$(dirname "$DB")/dev4.db"
if [ -f "$D4" ]; then
  B4=/root/dsd-backups/dev4-$(date +%Y%m%d-%H%M%S); mkdir -p "$B4"
  sqlite3 "$D4" ".backup '$B4/dev4.db'" && echo "✓ backup dev4.db → $B4"
  ls -dt /root/dsd-backups/dev4-* 2>/dev/null | tail -n +21 | xargs -r rm -rf
else
  T4="$D4.tmp"; rm -f "$T4"
  for t in OdOrder OdProduct OdStaff OdLog; do sqlite3 "$DB" ".schema $t" | sqlite3 "$T4"; done
  for t in OdOrder OdProduct OdStaff OdLog; do
    sqlite3 "$T4" "SELECT name FROM sqlite_master WHERE type='table' AND name='$t';" | grep -qx "$t" || { echo "❌ tạo dev4 thiếu bảng $t"; rm -f "$T4"; exit 1; }
  done
  mv "$T4" "$D4"; echo "➕ Đã tạo dev4.db (trống) cho web OD2"
fi
DB="$D4"
add_col OdOrder maDon "\"maDon\" TEXT NOT NULL DEFAULT ''"
add_col OdOrder createdBy "\"createdBy\" TEXT NOT NULL DEFAULT ''"
add_col OdOrder datBy "\"datBy\" TEXT NOT NULL DEFAULT ''"
add_col OdOrder chiTiet "\"chiTiet\" TEXT NOT NULL DEFAULT ''"
echo "✓ dev4.db sẵn sàng"
