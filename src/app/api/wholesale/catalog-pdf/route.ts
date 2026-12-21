import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { rtdbGet } from "@/lib/whatsapp-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FILE_NAME = "YAGA-Mobiles-Wholesale-Catalog.pdf";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const inline = url.searchParams.get("inline") === "1";
  const disposition = `${inline ? "inline" : "attachment"}; filename="${FILE_NAME}"`;

  // 1. Prefer latest hosted Cloudinary PDF recorded in RTDB wholesale/marketing/catalogPdf
  try {
    const meta = await rtdbGet<{ url?: string; updatedAt?: number }>("wholesale/marketing/catalogPdf");
    if (meta?.url && /^https?:\/\//i.test(meta.url)) {
      const upstream = await fetch(meta.url, { signal: AbortSignal.timeout(15000) });
      if (upstream.ok) {
        const buf = await upstream.arrayBuffer();
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": disposition,
            "Cache-Control": "public, max-age=300",
          },
        });
      }
    }
  } catch {
    // Fall through to bundled public/yaga-wholesale-catalog.pdf
  }

  // 2. Reliable local/bundled fallback in public/yaga-wholesale-catalog.pdf
  try {
    const pdfPath = path.join(process.cwd(), "public", "yaga-wholesale-catalog.pdf");
    const fileBuf = await fs.readFile(pdfPath);
    return new NextResponse(fileBuf, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": disposition,
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Wholesale PDF catalog not generated yet." },
      { status: 404 }
    );
  }
}
