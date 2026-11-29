import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin, notFound } from "@/lib/org-scope";
import { loadScopeById, portalData } from "@/lib/portal-server";

// "Zobrazit jako rodič" (2026-11-29): what a family's / person's portal shows, for an organization admin of THEIR
// organization, signed in. Read only -- GET is the only route here, so nothing a preview clicks can be saved
// (and the portal app refuses writes in preview before sending them, embed-client.ts).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ target: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isOrgAdmin(user)) return NextResponse.json({ error: "admin_only" }, { status: 403 });
  const scope = await loadScopeById((await params).target);
  if (!scope || scope.organizationId !== (await getActingOrgId(user))) return notFound();
  return NextResponse.json(await portalData(scope), { headers: { "Cache-Control": "no-store" } });
}
