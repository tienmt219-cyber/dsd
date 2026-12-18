import { NextRequest, NextResponse } from "next/server";
import { prisma3 } from "@/lib/prisma3";
import { prisma } from "@/lib/prisma"; // dev.db web1 — đọc STK chung
import { createHash } from "crypto";

// ── auth ────────────────────────────────────────────────────
// admin = DT_API_SECRET (mật khẩu anh đang dùng, thấy Doanh thu + Nhân viên + Tiến độ)
// staff = pass riêng từng nhân viên (bảng OdStaff trong dev3.db, lưu dạng hash)
// Pass chung OD_STAFF_SECRET đã TẮT.
const DT_API_SECRET = process.env.DT_API_SECRET ?? "mam2026secret";
type Role = "admin" | "staff";
type User = { role: Role; name: string };

const hashPass = (p: string) => createHash("sha256").update("od-staff:" + p).digest("hex");
const nowJST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

async function getUser(request: NextRequest): Promise<User | null> {
  const key = request.headers.get("x-api-key") || new URL(request.url).searchParams.get("key");
  if (!key) return null;
  if (key === DT_API_SECRET) return { role: "admin", name: "Admin" };
  const st = await prisma3.odStaff.findFirst({ where: { passHash: hashPass(key), active: true } });
  return st ? { role: "staff", name: st.name } : null;
}

// chi tiết đơn: [{sp, gia, sl}] → lưu JSON + gộp maSP/tenSP nhiều dòng, gia = tổng tiền hàng
type Line = { sp: string; ten: string; gia: number; sl: number };
async function buildLines(raw: unknown) {
  const arr = (Array.isArray(raw) ? raw : []) as Record<string, unknown>[];
  const lines: Line[] = arr
    .map((x) => ({ sp: String(x?.sp ?? "").trim().toUpperCase(), ten: "", gia: Math.max(0, Number(x?.gia) || 0), sl: Math.max(1, Number(x?.sl) || 1) }))
    .filter((x) => x.sp);
  if (!lines.length) return null;
  const prods = await prisma3.odProduct.findMany({ where: { maSP: { in: lines.map((l) => l.sp) } } });
  for (const l of lines) l.ten = prods.find((p) => p.maSP === l.sp)?.tenSP ?? "";
  return {
    chiTiet: JSON.stringify(lines),
    maSP: lines.map((l) => l.sp).join("\n"),
    tenSP: lines.some((l) => l.ten) ? lines.map((l) => l.ten).join("\n") : "",
    gia: lines.reduce((s, l) => s + l.gia * l.sl, 0),
    soLuong: 1,
  };
}

async function log(user: User, action: string, orderId = 0, detail = "") {
  try {
    await prisma3.odLog.create({ data: { at: nowJST(), staff: user.name, action, orderId, detail } });
  } catch { /* log lỗi không chặn thao tác chính */ }
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

const ST = ["Chưa đặt", "Đã đặt", "Đã đòi tiền"];

async function listAll(user: User) {
  const role = user.role;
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
  let staff: unknown[] = [];
  let logs: unknown[] = [];
  if (role === "admin") {
    [staff, logs] = await Promise.all([
      prisma3.odStaff.findMany({ orderBy: { id: "asc" }, select: { id: true, name: true, active: true, createdAt: true } }),
      prisma3.odLog.findMany({ orderBy: { id: "desc" }, take: 3000 }),
    ]);
  }
  return { success: true, _check: "od-v3", role, me: user.name, statuses: ST, orders, products, bank, staff, logs };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request);
    if (!user) return json({ error: "Unauthorized" }, 401);
    return json(await listAll(user));
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}

export async function POST(request: NextRequest) {
  let user: User | null;
  try { user = await getUser(request); } catch (e) { return json({ error: String(e) }, 500); }
  if (!user) return json({ error: "Unauthorized" }, 401);
  const role = user.role;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad JSON" }, 400);
  }
  const action = String(body.action ?? "");
  const today = nowJST().slice(0, 10); // ngày theo giờ Nhật

  try {
    switch (action) {
      // ══ ĐƠN ══════════════════════════════════════════════
      case "add": {
        // giỏ hàng: items[] nhiều SP cho 1 khách · ship tính 1 lần/giỏ (gắn món đầu)
        const tenKhach = String(body.tenKhach ?? "").trim();
        if (!tenKhach) return json({ error: "Thiếu tên khách" });
        if (Array.isArray(body.lines)) {
          // 1 đơn = 1 dòng, chi tiết nhiều sản phẩm
          const L = await buildLines(body.lines);
          if (!L) return json({ error: "Thiếu sản phẩm" });
          const trangThai = ST.includes(String(body.trangThai)) ? String(body.trangThai) : "Chưa đặt";
          const maDon = String(body.maDon ?? "").trim();
          const o = await prisma3.odOrder.create({
            data: {
              ...L, maDon, tenKhach, linkFb: String(body.linkFb ?? "").trim(),
              ship: Math.max(0, Number(body.ship ?? 0) || 0), trangThai, paid: false,
              note: String(body.note ?? "").trim(), ngayTao: today, giaGoc: 0,
              createdBy: user.name, datBy: trangThai !== "Chưa đặt" ? user.name : "",
            },
          });
          await log(user, "Tạo đơn", o.id, `${maDon ? maDon.replace(/\n/g, ", ") + " · " : ""}${tenKhach} · ${L.maSP.replace(/\n/g, ", ")}`);
          return json({ success: true, orders: [o] });
        }
        const rawItems = Array.isArray(body.items) && body.items.length
          ? (body.items as Record<string, unknown>[])
          : [{ maSP: body.maSP, soLuong: body.soLuong }];
        const items = rawItems
          .map((it) => ({
            maSP: String(it?.maSP ?? "").trim().toUpperCase(),
            soLuong: Math.max(1, Number(it?.soLuong) || 1),
            // giá nhập tay (mã lẻ / giá riêng); bỏ trống → lấy giá Catalog
            gia: it?.gia !== undefined && it?.gia !== null && it?.gia !== "" ? Math.max(0, Number(it.gia) || 0) : null,
            tenSP: it?.tenSP !== undefined && String(it.tenSP).trim() !== "" ? String(it.tenSP).trim() : null,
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
              tenSP: it.tenSP ?? p?.tenSP ?? "",
              gia: it.gia ?? p?.gia ?? 0,
              giaGoc: p?.giaGoc ?? 0,
              ship: i === 0 ? ship : 0,
              soLuong: it.soLuong,
              trangThai,
              paid: false,
              note,
              ngayTao: today,
              createdBy: user.name,
              datBy: trangThai !== "Chưa đặt" ? user.name : "",
            },
          });
          created.push(o);
          await log(user, "Tạo đơn", o.id, `${maDon ? maDon + " · " : ""}${tenKhach} · ${o.maSP} ×${o.soLuong}`);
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
          if (data.trangThai === "Chưa đặt") { data.paid = false; data.datBy = ""; } // lùi về chưa đặt thì bỏ CK
        }
        if (body.paid !== undefined) data.paid = Boolean(body.paid);
        if (Array.isArray(body.lines)) {
          const L = await buildLines(body.lines);
          if (!L) return json({ error: "Thiếu sản phẩm" });
          Object.assign(data, L);
        } else if (body.maSP !== undefined || body.gia !== undefined || body.soLuong !== undefined) {
          data.chiTiet = ""; // sửa tay mã/giá/SL ngoài bảng chi tiết → bỏ chi tiết cũ cho khỏi lệch
        }
        const before = await prisma3.odOrder.findUnique({ where: { id } });
        if (!before) return json({ error: "Đơn không tồn tại" });
        if (data.trangThai !== undefined && data.trangThai !== "Chưa đặt" && before.trangThai === "Chưa đặt") data.datBy = user.name;
        await prisma3.odOrder.update({ where: { id }, data });
        const ref = `${before.maDon ? before.maDon + " · " : ""}${before.tenKhach} · ${before.maSP}`;
        if (data.trangThai !== undefined && data.trangThai !== before.trangThai) await log(user, String(data.trangThai) === "Đã đặt" ? "Đặt hàng" : String(data.trangThai) === "Đã đòi tiền" ? "Đòi tiền" : "Về Chưa đặt", id, ref);
        if (data.paid !== undefined && data.trangThai === undefined && data.paid !== before.paid) await log(user, data.paid ? "Đánh dấu CK" : "Bỏ CK", id, ref);
        const edited = ["maDon", "tenKhach", "linkFb", "maSP", "soLuong", "ship", "note", "tenSP", "gia", "ngayTao", "lines"].filter((k) => body[k] !== undefined);
        if (edited.length) await log(user, "Sửa đơn", id, `${ref} · ${edited.join(", ")}`);
        return json({ success: true });
      }

      case "delete": {
        const id = Number(body.id);
        if (!id) return json({ error: "Thiếu id" });
        const o = await prisma3.odOrder.findUnique({ where: { id } });
        if (!o) return json({ error: "Đơn không tồn tại" });
        await prisma3.odOrder.delete({ where: { id } });
        await log(user, "Xoá đơn", id, `${o.maDon ? o.maDon + " · " : ""}${o.tenKhach} · ${o.maSP} ×${o.soLuong} · ¥${o.gia * o.soLuong + (o.ship || 0)} · ${o.trangThai} · tạo bởi ${o.createdBy || "?"}`);
        return json({ success: true });
      }

      // ══ CK: đánh dấu đã chuyển khoản theo nhóm id ═════════
      case "markCK": {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
        if (!ids.length) return json({ error: "Thiếu ids" });
        await prisma3.odOrder.updateMany({ where: { id: { in: ids } }, data: { paid: true } });
        await log(user, "Đánh dấu CK", ids[0], `${ids.length} món · ${String(body.name ?? "")}`);
        return json({ success: true });
      }
      case "askCK": {
        // đã gửi tin đòi tiền → chuyển "Đã đặt" sang "Đã đòi tiền"
        const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
        if (!ids.length) return json({ error: "Thiếu ids" });
        await prisma3.odOrder.updateMany({ where: { id: { in: ids }, trangThai: "Đã đặt" }, data: { trangThai: "Đã đòi tiền" } });
        await log(user, "Đòi tiền", ids[0], `${ids.length} món · ${String(body.name ?? "")}`);
        return json({ success: true });
      }
      case "unCK": {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean);
        if (!ids.length) return json({ error: "Thiếu ids" });
        await prisma3.odOrder.updateMany({ where: { id: { in: ids } }, data: { paid: false } });
        await log(user, "Bỏ CK", ids[0], `${ids.length} món · ${String(body.name ?? "")}`);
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
        const old = await prisma3.odProduct.findUnique({ where: { id } });
        if (!old) return json({ error: "SP không tồn tại" });
        const p = await prisma3.odProduct.update({ where: { id }, data });
        // đồng bộ giá/tên vào các đơn CHƯA ĐẶT dùng mã này (đơn đã đặt giữ giá cũ)
        if (body.syncOrders) {
          // chỉ đổi giá các đơn đang dùng đúng giá Catalog cũ — đơn đã nhập giá tay giữ nguyên
          await prisma3.odOrder.updateMany({
            where: { maSP: old.maSP, trangThai: "Chưa đặt", gia: old.gia },
            data: { tenSP: p.tenSP, gia: p.gia },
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

      // ══ NHÂN VIÊN (chỉ admin) ═════════════════════════════
      case "addStaff":
      case "updateStaff": {
        if (role !== "admin") return json({ error: "Chỉ admin" }, 403);
        const name = body.name !== undefined ? String(body.name).trim() : undefined;
        const pass = body.pass !== undefined ? String(body.pass).trim() : undefined;
        if (pass !== undefined) {
          if (pass.length < 4) return json({ error: "Pass tối thiểu 4 ký tự" });
          if (pass === DT_API_SECRET) return json({ error: "Không được trùng pass admin" });
          const dup = await prisma3.odStaff.findFirst({ where: { passHash: hashPass(pass) } });
          if (dup && dup.id !== Number(body.id)) return json({ error: "Pass này đã có người dùng" });
        }
        if (action === "addStaff") {
          if (!name || !pass) return json({ error: "Thiếu tên hoặc pass" });
          await prisma3.odStaff.create({ data: { name, passHash: hashPass(pass), active: true, createdAt: nowJST() } });
          await log(user, "Thêm nhân viên", 0, name);
        } else {
          const id = Number(body.id);
          if (!id) return json({ error: "Thiếu id" });
          const data: Record<string, unknown> = {};
          if (name) data.name = name;
          if (pass) data.passHash = hashPass(pass);
          if (body.active !== undefined) data.active = Boolean(body.active);
          const st = await prisma3.odStaff.update({ where: { id }, data });
          await log(user, pass ? "Đổi pass NV" : body.active !== undefined ? (data.active ? "Mở khoá NV" : "Khoá NV") : "Sửa NV", 0, st.name);
        }
        return json({ success: true });
      }

      default:
        return json({ error: "Unknown action: " + action }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}
