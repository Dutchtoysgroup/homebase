import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { AccessError, getUser } from "@/lib/access";
import { buildExport, exportHtml, exportMarkdown } from "@/lib/export";

/**
 * Export van een pagina: ?format=pdf (afdrukbare pagina, opslaan als PDF via de browser), doc (Word) of md (Markdown);
 * &sub=1 neemt alle subpagina's mee. Een database of bord kan ook als xlsx (Excel, R2): alle items, subitems en updates.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user?.active) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Onbekende pagina." }, { status: 404 });
  const url = new URL(req.url);
  const format = url.searchParams.get("format") ?? "pdf";
  try {
    if (format === "xlsx") {
      const { boardWorkbook } = await import("@/lib/board-export");
      const book = await boardWorkbook(user, id);
      const name = book.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 80) || "bord";
      return new NextResponse(new Uint8Array(book.data), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(name)}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`,
          "Cache-Control": "no-store",
        },
      });
    }
    const exp = await buildExport(user, id, { subpages: url.searchParams.get("sub") === "1" });
    const file = (exp.title || "export").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 80) || "export";
    const disposition = (ext: string) => `attachment; filename="${encodeURIComponent(file)}.${ext}"; filename*=UTF-8''${encodeURIComponent(file)}.${ext}`;
    if (format === "md") {
      return new NextResponse(exportMarkdown(exp), { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": disposition("md"), "Cache-Control": "no-store" } });
    }
    if (format === "doc") {
      return new NextResponse("﻿" + exportHtml(exp, { author: user.name }), { headers: { "Content-Type": "application/msword; charset=utf-8", "Content-Disposition": disposition("doc"), "Cache-Control": "no-store" } });
    }
    return new NextResponse(exportHtml(exp, { author: user.name, printButton: true }), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; script-src 'unsafe-hashes' 'sha256-MguIPR6qNR8D3B+eAlK+bIRTZe8t3wkOY4B/56Me9FU='" },
    });
  } catch (e) {
    if (e instanceof AccessError) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
}
