@AGENTS.md

# Token saving rules — PHẢI TUÂN THỦ

- KHÔNG dùng Agent tool trừ khi thật sự cần (search > 5 file hoặc task song song độc lập)
- Dùng Grep, Glob, Read trực tiếp thay vì spawn agent để search
- KHÔNG spawn nhiều agent cùng lúc khi có thể làm tuần tự
- Trả lời ngắn gọn, đi thẳng vào vấn đề
- KHÔNG giải thích dài dòng trừ khi user hỏi
- KHÔNG đọc lại file vừa edit (Edit tool đã xác nhận thành công)
- KHÔNG chạy agent để "verify" hoặc "double check" — tin kết quả tool
- Ưu tiên sửa 1 lần đúng, không sửa rồi đọc lại rồi sửa lại
- KHÔNG tự ý sửa code ngoài yêu cầu của user

# ═══ QUY TRÌNH DEPLOY — TUYỆT ĐỐI TUÂN THỦ ═══

## Deploy = chỉ cần push, KHÔNG SSH thủ công
- Push lên nhánh `genspark_ai_developer` → GitHub Actions (`.github/workflows/deploy-vps.yml`) **tự deploy** lên VPS 45.77.28.47 (/root/dsd, PM2 "dsd", port 3000, nginx 80→3000).
- Workflow tự: backup 3 DB → git pull --ff-only → chỉ đổi `public/*` thì KHÔNG build/restart → có code backend thì chạy migrate-dev3.sh + build + pm2 restart → build lỗi tự rollback.
- ❌ KHÔNG sửa `.github/workflows/deploy-vps.yml` trừ khi user yêu cầu rõ ràng.
- ❌ KHÔNG SSH vào VPS để sửa file tay / git checkout nhánh khác (từng gây sập web). Nếu buộc phải SSH để debug: chỉ đọc, không ghi.
- ❌ KHÔNG chạy `prisma db push` / `prisma migrate` trên VPS — DB có dữ liệu thật. Thêm cột = thêm lệnh ALTER TABLE vào `scripts/migrate-dev3.sh` (idempotent, chỉ ADD COLUMN).
- ❌ KHÔNG force-push, KHÔNG rebase lịch sử đã push. Trước khi push: `git fetch` + merge origin (giữ cả 2 phía khi conflict).

## Cấu trúc 3 web (KHÔNG trộn lẫn)
- Web1 `public/dreamteam.html` + `/api/dreamteam` → dev.db (prisma)
- Web2 `public/dreamteam2.html` + `/api/dreamteam2` → dev2.db (prisma2)
- Web OD `public/od.html` + `/api/od` → dev3.db (prisma3)
- Giữ nguyên tính năng từ nhánh merge: `public/order.html`, `/api/staff-orders`, route `/order`.
- 3 file HTML là app React 1 file (inline Babel JSX). **CDN phải ghim version**: react@18.3.1, react-dom@18.3.1, @babel/standalone@7.27.5 — bỏ ghim = trang trắng.

## Trước khi commit file HTML
Bắt buộc validate JSX (block `<script type="text/babel">`) bằng @babel/core transformSync. Lỗi cú pháp = trang trắng cho user thật đang dùng.

## Sau khi push
Chờ ~1 phút (file public/) hoặc ~6 phút (có build), rồi curl kiểm tra http://45.77.28.47/dreamteam.html, /dreamteam2.html, /od.html trả 200 và chứa code mới.
