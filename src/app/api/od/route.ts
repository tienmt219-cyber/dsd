import { NextRequest, NextResponse } from "next/server";
import { prisma3 } from "@/lib/prisma3";
import { prisma } from "@/lib/prisma"; // dev.db web1 — đọc STK chung

// ── auth: 2 cấp ─────────────────────────────────────────────
// admin  = DT_API_SECRET (mật khẩu anh đang dùng, thấy Doanh thu)
// staff  = OD_STAFF_SECRET (nhân viên, không thấy Doanh thu)
const DT_API_SECRET = process.env.DT_API_SECRET ?? "mam2026secret";
const OD_STAFF_SECRET = process.env.OD_STAFF_SECRET ?? "od2026";

function getRole(request: NextRequest): "admin" | "staff" | null {
  const key = request.headers.get("x-api-key") || new URL(request.url).searchParams.get("key");
  if (key === DT_API_SECRET) return "admin";
  if (key === OD_STAFF_SECRET) return "staff";
  return null;
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

const ST = ["Chưa đặt", "Đã đặt"];

async function listAll(role: "admin" | "staff") {
  let [orders, products] = await Promise.all([
    prisma3.odOrder.findMany({ orderBy: { id: "desc" } }),
    prisma3.odProduct.findMany({ orderBy: { maSP: "asc" } }),
  ]);
  // nhân viên không thấy giá gốc (không tính được lãi)
  if (role === "staff") {
    orders = orders.map((o) => ({ ...o, giaGoc: 0 }));
    products = products.map((p) => ({ ...p, giaGoc: 0 }));
  }
  // STK dùng chung từ web1 (DtSetting dev.db)
  let bank = "";
  try {
    const s = await prisma.dtSetting.findUnique({ where: { key: "bank_info" } });
    bank = s?.value ?? "";
  } catch { /* web1 db chưa có bảng thì bỏ qua */ }
  return { success: true, _check: "od-v2", role, statuses: ST, orders, products, bank };
}

export async function GET(request: NextRequest) {
  const role = getRole(request);
  if (!role) return json({ error: "Unauthorized" }, 401);
  try {
    return json(await listAll(role));
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}

export async function POST(request: NextRequest) {
  const role = getRole(request);
  if (!role) return json({ error: "Unauthorized" }, 401);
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
      // ══ ĐƠN ══════════════════════════════════════════════
      case "add": {
        // giỏ hàng: items[] nhiều SP cho 1 khách · ship tính 1 lần/giỏ (gắn món đầu)
        const tenKhach = String(body.tenKhach ?? "").trim();
        if (!tenKhach) return json({ error: "Thiếu tên khách" });
        const rawItems = Array.isArray(body.items) && body.items.length
          ? (body.items as Record<string, unknown>[])
          : [{ maSP: body.maSP, soLuong: body.soLuong }];
        const items = rawItems
          .map((it) => ({
            maSP: String(it?.maSP ?? "").trim().toUpperCase(),
            soLuong: Math.max(1, Number(it?.soLuong) || 1),
          }))
          .filter((it) => it.maSP);
        if (!items.length) return json({ error: "Thiếu mã SP" });
        const ship = Math.max(0, Number(body.ship ?? 600) || 0);
        const linkFb = String(body.linkFb ?? "").trim();
        const maDon = String(body.maDon ?? "").trim();
        const note = String(body.note ?? "").trim();
        const trangThai = ST.includes(String(body.trangThai)) ? String(body.trangThai) : "Chưa đặt";
        const created = [];
        let noCatalog = false;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const p = await prisma3.odProduct.findFirst({ where: { maSP: it.maSP } });
          if (!p) noCatalog = true;
          const o = await prisma3.odOrder.create({
            data: {
              tenKhach,
              linkFb,
              maDon,
              maSP: it.maSP,
              tenSP: p?.tenSP ?? "",
              gia: p?.gia ?? 0,
              giaGoc: p?.giaGoc ?? 0,
              ship: i === 0 ? ship : 0,
              soLuong: it.soLuong,
              trangThai,
              paid: false,
              note,
              ngayTao: today,
            },
          });
          created.push(o);
        }
        return json({ success: true, orders: created, noCatalog });
      }

      case "update": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        const data: Record<string, unknown> = {};
        if (body.tenKhach !== undefined) data.tenKhach = String(body.tenKhach).trim();
        if (body.linkFb !== undefined) data.linkFb = String(body.linkFb).trim();
        if (body.note !== undefined) data.note = String(body.note).trim();
        if (body.soLuong !== undefined) data.soLuong = Math.max(1, Number(body.soLuong) || 1);
        if (body.ship !== undefined) data.ship = Math.max(0, Number(body.ship) || 0);
        if (body.maSP !== undefined) {
          const maSP = String(body.maSP).trim().toUpperCase();
          data.maSP = maSP;
          const p = await prisma3.odProduct.findFirst({ where: { maSP } });
          if (p) { data.tenSP = p.tenSP; data.gia = p.gia; data.giaGoc = p.giaGoc; }
        }
        if (body.maDon !== undefined) data.maDon = String(body.maDon).trim();
        if (body.tenSP !== undefined) data.tenSP = String(body.tenSP).trim();
        if (body.gia !== undefined) data.gia = Math.max(0, Number(body.gia) || 0);
        if (body.ngayTao !== undefined) data.ngayTao = String(body.ngayTao).trim();
        if (body.trangThai !== undefined && ST.includes(String(body.trangThai))) {
          data.trangThai = String(body.trangThai);
          if (data.trangThai === "Chưa đặt") data.paid = false; // lùi về chưa đặt thì bỏ CK
        }
        if (body.paid !== undefined) data.paid = Boolean(body.paid);
        await prisma3.odOrder.update({ where: { id }, data });
        return json({ success: true });
      }

      case "delete": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        await prisma3.odOrder.delete({ where: { id } });
        return json({ success: true });
      }

      // ══ CK: đánh dấu đã chuyển khoản theo nhóm id ═════════
      case "markCK": {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
        if (!ids.length) return json({ error: "Thiếu ids" });
        await prisma3.odOrder.updateMany({ where: { id: { in: ids } }, data: { paid: true } });
        return json({ success: true });
      }
      case "unCK": {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
        if (!ids.length) return json({ error: "Thiếu ids" });
        await prisma3.odOrder.updateMany({ where: { id: { in: ids } }, data: { paid: false } });
        return json({ success: true });
      }

      // ══ CATALOG ═══════════════════════════════════════════
      case "addProduct": {
        const maSP = String(body.maSP ?? "").trim().toUpperCase();
        if (!maSP) return json({ error: "Thiếu mã SP" });
        const dup = await prisma3.odProduct.findFirst({ where: { maSP } });
        if (dup) return json({ error: `Mã ${maSP} đã tồn tại` });
        const p = await prisma3.odProduct.create({
          data: {
            maSP,
            tenSP: String(body.tenSP ?? "").trim(),
            gia: Number(body.gia) || 0,
            giaGoc: Number(body.giaGoc) || 0,
            note: String(body.note ?? "").trim(),
          },
        });
        return json({ success: true, product: p });
      }

      case "updateProduct": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        const data: Record<string, unknown> = {};
        if (body.tenSP !== undefined) data.tenSP = String(body.tenSP).trim();
        if (body.gia !== undefined) data.gia = Number(body.gia) || 0;
        if (body.giaGoc !== undefined) data.giaGoc = Number(body.giaGoc) || 0;
        if (body.note !== undefined) data.note = String(body.note).trim();
        if (body.maSP !== undefined) data.maSP = String(body.maSP).trim().toUpperCase();
        const p = await prisma3.odProduct.update({ where: { id }, data });
        // đồng bộ giá/tên vào các đơn CHƯA ĐẶT dùng mã này (đơn đã đặt giữ giá cũ)
        if (body.syncOrders) {
          await prisma3.odOrder.updateMany({
            where: { maSP: p.maSP, trangThai: "Chưa đặt" },
            data: { tenSP: p.tenSP, gia: p.gia, giaGoc: p.giaGoc },
          });
        }
        return json({ success: true, product: p });
      }

      case "deleteProduct": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        await prisma3.odProduct.delete({ where: { id } });
        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action: " + action }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}
