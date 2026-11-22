import { NextRequest, NextResponse } from "next/server";
import { prisma3 as prisma } from "@/lib/prisma3";

// ── auth (dùng chung secret với dreamteam) ──────────────────
const DT_API_SECRET = process.env.DT_API_SECRET ?? "mam2026secret";

function checkAuth(request: NextRequest): boolean {
  const key = request.headers.get("x-api-key") || new URL(request.url).searchParams.get("key");
  return key === DT_API_SECRET;
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

const ST = ["Mới", "Đã đặt", "Hàng về", "Đã gửi"];

async function listAll() {
  const orders = await prisma.odOrder.findMany({ orderBy: [{ sortKey: "asc" }, { id: "asc" }] });
  return { success: true, _check: "od-v1", statuses: ST, orders };
}

export async function GET(request: NextRequest) {
  if (!checkAuth(request)) return json({ error: "Unauthorized" }, 401);
  try {
    return json(await listAll());
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}

export async function POST(request: NextRequest) {
  if (!checkAuth(request)) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad JSON" }, 400);
  }
  const action = String(body.action ?? "");
  const today = new Date().toISOString().slice(0, 10);

  try {
    switch (action) {
      // ── thêm đơn ──
      case "add": {
        const tenKhach = String(body.tenKhach ?? "").trim();
        if (!tenKhach) return json({ error: "Thiếu tên khách" });
        const max = await prisma.odOrder.aggregate({ _max: { sortKey: true } });
        const o = await prisma.odOrder.create({
          data: {
            tenKhach,
            linkFb: String(body.linkFb ?? "").trim(),
            matHang: String(body.matHang ?? "").trim(),
            trangThai: ST.includes(String(body.trangThai)) ? String(body.trangThai) : "Mới",
            paid: Boolean(body.paid),
            note: String(body.note ?? "").trim(),
            sortKey: (max._max.sortKey ?? 0) + 1,
            ngayTao: today,
          },
        });
        return json({ success: true, order: o });
      }

      // ── sửa đơn ──
      case "update": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        const data: Record<string, unknown> = {};
        if (body.tenKhach !== undefined) data.tenKhach = String(body.tenKhach).trim();
        if (body.linkFb !== undefined) data.linkFb = String(body.linkFb).trim();
        if (body.matHang !== undefined) data.matHang = String(body.matHang).trim();
        if (body.note !== undefined) data.note = String(body.note).trim();
        if (body.trangThai !== undefined && ST.includes(String(body.trangThai))) data.trangThai = String(body.trangThai);
        if (body.paid !== undefined) data.paid = Boolean(body.paid);
        await prisma.odOrder.update({ where: { id }, data });
        return json({ success: true });
      }

      // ── kéo thả: đổi trạng thái + vị trí ──
      case "move": {
        const id = Number(body.id);
        const trangThai = String(body.trangThai ?? "");
        if (!id || !ST.includes(trangThai)) return json({ error: "Thiếu id/trạng thái" });
        // sortKey mới: đặt giữa 2 đơn lân cận (beforeKey/afterKey từ client), hoặc cuối cột
        let sortKey: number;
        const bk = body.beforeKey !== undefined && body.beforeKey !== null ? Number(body.beforeKey) : null;
        const ak = body.afterKey !== undefined && body.afterKey !== null ? Number(body.afterKey) : null;
        if (bk !== null && ak !== null) sortKey = (bk + ak) / 2;
        else if (ak !== null) sortKey = ak - 1;
        else if (bk !== null) sortKey = bk + 1;
        else {
          const max = await prisma.odOrder.aggregate({ _max: { sortKey: true } });
          sortKey = (max._max.sortKey ?? 0) + 1;
        }
        await prisma.odOrder.update({ where: { id }, data: { trangThai, sortKey } });
        return json({ success: true });
      }

      // ── gạt thanh toán ──
      case "togglePaid": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        const o = await prisma.odOrder.findUnique({ where: { id } });
        if (!o) return json({ error: "Không tìm thấy đơn" });
        await prisma.odOrder.update({ where: { id }, data: { paid: !o.paid } });
        return json({ success: true, paid: !o.paid });
      }

      // ── xoá đơn ──
      case "delete": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        await prisma.odOrder.delete({ where: { id } });
        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action: " + action }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}
