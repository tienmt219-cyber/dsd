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
