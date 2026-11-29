import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getActingOrgId, isOrgAdmin } from "@/lib/org-scope";
import { loadScopeById } from "@/lib/portal-server";
import { publicOrg } from "@/lib/public-host";
import { pageAppearance } from "@/lib/public-appearance";
import { withPublicTexts } from "@/lib/public-texts";
import PublicFrame from "@/components/embed/PublicFrame";
import PortalApp from "@/app/(public)/p/[token]/PortalApp";
import PreviewStrip from "./PreviewStrip";

// "Zobrazit jako rodič" (2026-11-29): the family's / person's parent portal inside the admin (menus stay), for an
// organization admin, read only -- the orange strip on top, nothing clicked here is saved (see the API route).
export default async function PortalPreviewPage({ params }: { params: Promise<{ target: string }> }) {
  const user = await getCurrentUser();
  if (!user || !isOrgAdmin(user)) notFound();
  const { target } = await params;
  const scope = await loadScopeById(target);
  if (!scope || scope.organizationId !== (await getActingOrgId(user))) notFound();
  const [rows, org] = await Promise.all([
    prisma.translation.findMany({ where: { OR: [{ key: { startsWith: "portal." } }, { key: { startsWith: "ticketForm." } }] }, select: { key: true, cs: true } }),
    publicOrg(scope.organizationId),
  ]);
  const appearance = pageAppearance(org, "portal", false);
  // The admin's own light / dark choice stays: the organization's forced theme isn't applied here.
  const { publicTheme: _theme, ...look } = (appearance ?? {}) as Record<string, unknown>;
  void _theme;
  const back = scope.kind === "family" ? "/children" : `/children/${scope.id}`;
  return (
    <div>
      <PreviewStrip name={scope.name} back={back} />
      <PublicFrame embed={false} theme={null} appearance={look as never}>
        <PortalApp token="" org={org} help={{ recovery: false, joinHref: null }} previewApi={`/api/portal-preview/${target}`} strings={withPublicTexts(Object.fromEntries(rows.map((r) => [r.key, r.cs])), org.publicTexts)} />
      </PublicFrame>
    </div>
  );
}
