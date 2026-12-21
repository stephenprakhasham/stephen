import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { rtdbGet } from "@/lib/whatsapp-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BrochureMeta = {
  url?: string;
  generatedAt?: string;
  sizeBytes?: number;
  stages?: number;
};

export async function GET(req: NextRequest) {
  try {
    const langParam = req.nextUrl.searchParams.get("lang")?.toLowerCase();
    const isTamil = langParam === "ta";
    const inline = req.nextUrl.searchParams.get("inline") === "1";

    const rtdbKey = isTamil ? "digitalMarketing/brochurePdfTa" : "digitalMarketing/brochurePdfEn";
    const fileName = isTamil
      ? "YagaDigiNexus-Tamil-Brochure.pdf"
      : "YagaDigiNexus-English-Brochure.pdf";
    const publicRel = isTamil
      ? "yagadiginexus-brochure-ta.pdf"
      : "yagadiginexus-brochure-en.pdf";

    let pdfBuffer: Buffer | null = null;
    let source = "public";
    let generatedAt = "";

    const meta = (await rtdbGet(rtdbKey).catch(() => null)) as BrochureMeta | null;
    if (meta?.url && meta.url.startsWith("http")) {
      try {
        const res = await fetch(meta.url, { cache: "no-store" });
        if (res.ok) {
          const arr = await res.arrayBuffer();
          if (arr.byteLength > 1000) {
            pdfBuffer = Buffer.from(arr);
            source = "cloudinary";
            generatedAt = meta.generatedAt || "";
          }
        }
      } catch {
        // Fallback to public static PDF
      }
    }

    if (!pdfBuffer) {
      const publicPath = path.join(process.cwd(), "public", publicRel);
      if (fs.existsSync(publicPath)) {
        pdfBuffer = fs.readFileSync(publicPath);
        source = "public";
      }
    }

    if (!pdfBuffer) {
      return NextResponse.json(
        { ok: false, error: `Brochure PDF (${isTamil ? "ta" : "en"}) is not available yet.` },
        { status: 404 }
      );
    }

    const disposition = inline ? "inline" : "attachment";
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${fileName}"`,
        "Cache-Control": "no-store, max-age=0",
        "X-Brochure-Source": source,
        ...(generatedAt ? { "X-Brochure-Generated-At": generatedAt } : {}),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to serve brochure PDF" },
      { status: 500 }
    );
  }
}
