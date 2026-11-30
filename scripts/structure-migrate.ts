// The one field structure (2026-11-30): per organization, store the structure (Základní, Podrobné, the own sections
// with their level) and put the fields hidden from parents that have no own section into a new "Interní" section
// (level basic, like them) -- so nothing visibly moves. Counts only. Dry run unless --apply.
//   npx tsx scripts/structure-migrate.ts            (dry run)
//   npx tsx scripts/structure-migrate.ts --apply
async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { readStructure } = await import("../src/lib/portal-rules");
  const apply = process.argv.includes("--apply");
  const orgs = await prisma.organization.findMany({ select: { id: true, portalProfileSections: true } });
  let i = 0;
  for (const org of orgs) {
    i++;
    const structure = readStructure(org.portalProfileSections);
    const own = new Set(structure.filter((s) => !s.builtin).map((s) => s.key));
    const hidden = await prisma.participantFieldTemplate.findMany({ where: { organizationId: org.id, portalAccess: "hidden" }, select: { id: true, profileSection: true, level: true } });
    const loose = hidden.filter((f) => !(f.profileSection && own.has(f.profileSection)));
    let intern = structure.find((s) => !s.builtin && s.label.trim().toLowerCase() === "interní");
    const next = [...structure];
    if (loose.length && !intern) {
      intern = { key: `sintern${Math.random().toString(36).slice(2, 6)}`, label: "Interní", level: "basic" };
      next.push(intern);
    }
    console.log(`org ${i}: sections ${structure.length} -> ${next.length}, hidden fields ${hidden.length}, moving to Interní ${loose.length}`);
    if (!apply) continue;
    await prisma.organization.update({ where: { id: org.id }, data: { portalProfileSections: next.map((s) => (s.builtin ? { key: s.key, label: s.label } : { key: s.key, label: s.label, level: s.level })) } });
    if (intern && loose.length) await prisma.participantFieldTemplate.updateMany({ where: { id: { in: loose.map((f) => f.id) } }, data: { profileSection: intern.key, level: intern.level } });
  }
  console.log(apply ? "applied" : "dry run (use --apply)");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });
export {};
