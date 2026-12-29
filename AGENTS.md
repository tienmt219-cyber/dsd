<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Deploy & rules
Đọc kỹ mục "QUY TRÌNH DEPLOY" trong `CLAUDE.md` TRƯỚC KHI sửa bất kỳ file nào.
Tóm tắt: deploy = push lên `genspark_ai_developer` (GitHub Actions tự deploy VPS). KHÔNG SSH sửa tay, KHÔNG prisma migrate/db push (DB có dữ liệu thật), KHÔNG force-push, validate JSX trước khi commit file public/*.html.
