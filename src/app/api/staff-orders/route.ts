import { NextRequest, NextResponse } from "next/server";
import Database from "better-sqlite3";
import path from "path";
import crypto from "crypto";

function getDb() {
  return new Database(path.join(process.cwd(), "dev.db"));
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function GET() {
  const db = getDb();
  const orders = db.prepare("SELECT * FROM StaffOrder ORDER BY createdAt DESC").all();
  db.close();
  return json({ success: true, orders });
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { action } = body;
  const db = getDb();

  try {
    if (action === "add") {
      const { maDon, tenKhach, linkFb, donHang, trangThai, note } = body;
      if (!tenKhach) return json({ error: "Thiếu tên khách" }, 400);
      const id = crypto.randomUUID().replace(/-/g, "").slice(0, 25);
      const now = new Date().toISOString();
      db.prepare(
        "INSERT INTO StaffOrder (id,maDon,tenKhach,linkFb,donHang,trangThai,daThanhToan,note,createdAt,updatedAt) VALUES (?,?,?,?,?,?,0,?,?,?)"
      ).run(id, maDon || "", tenKhach.trim(), linkFb || "", donHang || "", trangThai || "Mới", note || null, now, now);
      db.close();
      return json({ success: true });
    }

    if (action === "update") {
      const { id, maDon, tenKhach, linkFb, donHang, trangThai, daThanhToan, note } = body;
      if (!id) return json({ error: "Thiếu id" }, 400);
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (maDon !== undefined) { sets.push("maDon=?"); vals.push(maDon); }
      if (tenKhach !== undefined) { sets.push("tenKhach=?"); vals.push(String(tenKhach).trim()); }
      if (linkFb !== undefined) { sets.push("linkFb=?"); vals.push(linkFb); }
      if (donHang !== undefined) { sets.push("donHang=?"); vals.push(donHang); }
      if (trangThai !== undefined) { sets.push("trangThai=?"); vals.push(trangThai); }
      if (daThanhToan !== undefined) { sets.push("daThanhToan=?"); vals.push(daThanhToan ? 1 : 0); }
      if (note !== undefined) { sets.push("note=?"); vals.push(note || null); }
      sets.push("updatedAt=?"); vals.push(new Date().toISOString());
      vals.push(id);
      db.prepare(`UPDATE StaffOrder SET ${sets.join(",")} WHERE id=?`).run(...vals);
      db.close();
      return json({ success: true });
    }

    if (action === "delete") {
      const { id } = body;
      if (!id) return json({ error: "Thiếu id" }, 400);
      db.prepare("DELETE FROM StaffOrder WHERE id=?").run(id);
      db.close();
      return json({ success: true });
    }

    db.close();
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    db.close();
    return json({ error: String(e) }, 500);
  }
}
