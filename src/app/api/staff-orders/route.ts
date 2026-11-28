import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function GET() {
  const orders = await prisma.staffOrder.findMany({
    orderBy: { createdAt: "desc" },
  });
  return json({ success: true, orders });
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { action } = body;

  if (action === "add") {
    const { maDon, tenKhach, linkFb, donHang, trangThai, note } = body;
    if (!tenKhach) return json({ error: "Thiếu tên khách" }, 400);
    const order = await prisma.staffOrder.create({
      data: {
        maDon: maDon || "",
        tenKhach: tenKhach.trim(),
        linkFb: linkFb || "",
        donHang: donHang || "",
        trangThai: trangThai || "Mới",
        daThanhToan: false,
        note: note || null,
      },
    });
    return json({ success: true, order });
  }

  if (action === "update") {
    const { id, ...fields } = body;
    if (!id) return json({ error: "Thiếu id" }, 400);
    const data: Record<string, unknown> = {};
    if (fields.maDon !== undefined) data.maDon = fields.maDon;
    if (fields.tenKhach !== undefined) data.tenKhach = String(fields.tenKhach).trim();
    if (fields.linkFb !== undefined) data.linkFb = fields.linkFb;
    if (fields.donHang !== undefined) data.donHang = fields.donHang;
    if (fields.trangThai !== undefined) data.trangThai = fields.trangThai;
    if (fields.daThanhToan !== undefined) data.daThanhToan = !!fields.daThanhToan;
    if (fields.note !== undefined) data.note = fields.note || null;
    const order = await prisma.staffOrder.update({ where: { id }, data });
    return json({ success: true, order });
  }

  if (action === "delete") {
    const { id } = body;
    if (!id) return json({ error: "Thiếu id" }, 400);
    await prisma.staffOrder.delete({ where: { id } });
    return json({ success: true });
  }

  return json({ error: "Unknown action" }, 400);
}
