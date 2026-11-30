import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getUser } from "@/lib/access";
import { weekStart } from "@/lib/db-model";
import { myWeek, weekCsv } from "@/lib/time-tracking";

/** Je eigen uren van een week als CSV (voor Excel, school of je begeleider). */
export async function GET(req: Request) {
  const session = await auth();
  const user = session?.user?.id ? await getUser(session.user.id) : undefined;
  if (!user?.active) return NextResponse.json({ error: "Log opnieuw in." }, { status: 401 });
  const week = new URL(req.url).searchParams.get("week") ?? "";
  const start = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(week) ? week : new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" }));
  const { entries } = await myWeek(user, start);
  return new NextResponse("﻿" + weekCsv(entries), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="uren-${start}.csv"`, "Cache-Control": "no-store" },
  });
}
