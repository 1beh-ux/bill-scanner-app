import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin } from "@/lib/org-scope";
import { YEAR_MODES, availablePeopleColumns, exportShareWith, runPeopleExport } from "@/lib/people-export";

// Exporty do tabulek for the whole organization (2026-12-01, src/lib/people-export.ts). Organization admins.
// GET: the exports, the columns (grouped), whom to share the sheet with. POST: saveExport {id?, name, sheetUrl,
// columns, headers, yearMode, everyHours?, dailyAt?, active} | deleteExport {id} | runExport {id}.
async function guard() {
  const user = await getCurrentUser();
  if (!user) return { denied: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  if (!isOrgAdmin(user)) return { denied: NextResponse.json({ error: "admin_only" }, { status: 403 }) };
  return { organizationId: await getActingOrgId(user) };
}

async function view(organizationId: string) {
  const [exports, cols, share] = await Promise.all([
    prisma.orgSheetExport.findMany({ where: { organizationId }, orderBy: { createdAt: "asc" } }),
    availablePeopleColumns(organizationId),
    exportShareWith(organizationId),
  ]);
  return {
    exports: exports.map((x) => ({ ...x, kind: "people", conditions: [], sheetUrl: x.sheetId ? `https://docs.google.com/spreadsheets/d/${x.sheetId}` : null })),
    columns: { people: cols.columns },
    groups: { people: cols.groups },
    years: cols.years,
    conditions: [],
    shareWith: share,
  };
}

export async function GET() {
  const g = await guard();
  if ("denied" in g) return g.denied;
  return NextResponse.json(await view(g.organizationId));
}

export async function POST(req: NextRequest) {
  const g = await guard();
  if ("denied" in g) return g.denied;
  const { organizationId } = g;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  let run: unknown;
  if (b.action === "saveExport") {
    const name = str(b.name, 100);
    if (!name) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const allowed = new Set((await availablePeopleColumns(organizationId)).columns.map((c) => c.key));
    const columns = Array.isArray(b.columns) ? [...new Set(b.columns.filter((c): c is string => typeof c === "string" && allowed.has(c)))] : [];
    const rawHeaders = (b.headers && typeof b.headers === "object" ? b.headers : {}) as Record<string, unknown>;
    const headers = Object.fromEntries(columns.map((c) => [c, typeof rawHeaders[c] === "string" ? (rawHeaders[c] as string).trim().slice(0, 100) : ""]).filter(([, h]) => h));
    const yearMode = YEAR_MODES.includes(b.yearMode as never) ? (b.yearMode as string) : "columns";
    const everyHours = typeof b.everyHours === "number" && b.everyHours >= 1 && b.everyHours <= 168 ? Math.round(b.everyHours) : null;
    const dailyAt = typeof b.dailyAt === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(b.dailyAt) ? b.dailyAt : null;
    const sheetId = str(b.sheetUrl, 300).match(/[-\w]{25,}/)?.[0] ?? null;
    const data = { name, columns, headers: Object.keys(headers).length ? headers : Prisma.DbNull, yearMode, everyHours, dailyAt, active: b.active !== false, sheetId };
    if (typeof b.id === "string") {
      const before = await prisma.orgSheetExport.findFirst({ where: { id: b.id, organizationId } });
      if (!before) return NextResponse.json({ error: "not_found" }, { status: 404 });
      // Another sheet or another year mode starts the history afresh.
      const restart = before.sheetId !== sheetId || before.yearMode !== yearMode;
      await prisma.orgSheetExport.update({ where: { id: b.id }, data: { ...data, ...(restart && { appendState: Prisma.DbNull }) } });
    } else await prisma.orgSheetExport.create({ data: { organizationId, ...data } });
  } else if (b.action === "deleteExport" && typeof b.id === "string") {
    await prisma.orgSheetExport.deleteMany({ where: { id: b.id, organizationId } });
  } else if (b.action === "runExport" && typeof b.id === "string") {
    if (!(await prisma.orgSheetExport.findFirst({ where: { id: b.id, organizationId }, select: { id: true } }))) return NextResponse.json({ error: "not_found" }, { status: 404 });
    run = await runPeopleExport(b.id);
  } else return NextResponse.json({ error: "bad_request" }, { status: 400 });
  return NextResponse.json({ ...(await view(organizationId)), run });
}
