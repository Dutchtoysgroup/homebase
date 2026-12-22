import "server-only";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { boardRules, pages, users } from "@/db/schema";
import { AccessError, batchPageAccess, boardPeople, getPageAccess, listColleagues, loadBoardRules, type CurrentUser } from "./access";
import { invoerKolommen, waardenUit } from "./bord-invoer";
import { listBoardChoices } from "./board-list";
import { resolveBoardPerms, type BoardRule } from "./board-model";
import { dbSchemaSchema } from "./db-validation";
import type { DbSchema } from "./db-model";
import { can } from "./permissions";
import type { RegelBord, RegelBron } from "./een-regel-model";
import { t } from "./teksten";

/**
 * De serverkant van Eén regel (Labs-flag een-regel): welke borden en collega's je kunt noemen, wie bij een bord kan, en
 * het item maken. Er wordt hier nooit iets gedeeld of een bord gemaakt; wie er niet bij kan, krijgt het item niet.
 */

const eersteGroep = (schema: DbSchema, perms: ReturnType<typeof resolveBoardPerms>) =>
  schema.properties.find((p) => p.id === schema.board?.groupProperty)?.options?.find((o) => !perms.readOnlyGroups.has(o.id))?.name ?? null;

/** De borden waar jij items op mag zetten, met wat een regel daar kan invullen, en je collega's. */
export async function regelBron(user: CurrentUser): Promise<RegelBron> {
  const [ruimtes, personen] = await Promise.all([listBoardChoices(user), listColleagues()]);
  const alle = ruimtes.flatMap((s) => s.boards.filter((b) => b.kind === "board" && !b.archivedAt).map((b) => ({ ...b, spaceName: s.name })));
  const ids = alle.map((b) => b.id);
  const levels = ids.length ? await batchPageAccess(user, ids) : new Map();
  const mijn = alle.filter((b) => can.edit(levels.get(b.id) ?? "none"));
  if (!mijn.length) return { ik: user.id, borden: [], personen: personen.map(({ id, name, awayUntil }) => ({ id, name, awayUntil })) };
  const mijnIds = mijn.map((b) => b.id);
  const [schemas, regels] = await Promise.all([
    db.select({ id: pages.id, schema: pages.dbSchema }).from(pages).where(inArray(pages.id, mijnIds)),
    db.select({ pageId: boardRules.pageId, targetType: boardRules.targetType, targetId: boardRules.targetId, viewers: boardRules.viewers, editors: boardRules.editors })
      .from(boardRules).where(inArray(boardRules.pageId, mijnIds)),
  ]);
  const schemaVan = new Map(schemas.map((s) => [s.id, s.schema]));
  const regelsVan = new Map<string, BoardRule[]>();
  for (const { pageId, ...r } of regels) regelsVan.set(pageId, [...(regelsVan.get(pageId) ?? []), { ...r, viewers: r.viewers ?? null, editors: r.editors ?? null }]);
  const borden = mijn.flatMap((b): RegelBord[] => {
    const schema = dbSchemaSchema.safeParse(schemaVan.get(b.id));
    if (!schema.success) return [];
    const perms = resolveBoardPerms(regelsVan.get(b.id) ?? [], user.id, can.manage(levels.get(b.id)!));
    const groep = eersteGroep(schema.data, perms);
    if (!groep) return []; // elke groep is voor jou op slot
    const kolommen = invoerKolommen(schema.data, perms.readOnlyColumns);
    return [{ id: b.id, title: b.title, spaceName: b.spaceName, groep, dag: Boolean(kolommen.dag), persoon: Boolean(kolommen.persoon), favorite: b.favorite, updatedAt: b.updatedAt }];
  });
  return { ik: user.id, borden, personen: personen.map(({ id, name, awayUntil }) => ({ id, name, awayUntil })) };
}

/** Van deze borden: die waar deze collega ook bij kan. Alleen borden die jij zelf ziet. */
export async function bordenMet(user: CurrentUser, persoon: string, borden: string[]): Promise<string[]> {
  const mijn = await batchPageAccess(user, borden);
  const zichtbaar = borden.filter((b) => can.read(mijn.get(b) ?? "none"));
  const [wie] = await db.select({ id: users.id, isAdmin: users.isAdmin, active: users.active, name: users.name, email: users.email }).from(users).where(and(eq(users.id, persoon), eq(users.active, true)));
  if (!wie || !zichtbaar.length) return [];
  const zijn = await batchPageAccess(wie, zichtbaar);
  return zichtbaar.filter((b) => can.read(zijn.get(b) ?? "none"));
}

export const regelItemInput = z.object({
  boardId: z.uuid(),
  title: z.string().trim().min(1).max(300),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).nullable().default(null),
  people: z.array(z.uuid()).max(20).default([]),
});

/** Het bord, als jij er items op mag zetten, met de kolommen die een getypte dag en persoon invullen. */
async function schrijfBord(user: CurrentUser, boardId: string) {
  const { page, level } = await getPageAccess(user, boardId);
  const parsed = dbSchemaSchema.safeParse(page.dbSchema);
  if (page.kind !== "database" || page.deletedAt || !parsed.success || !can.edit(level)) throw new AccessError(t("eenRegel.geenRecht"));
  const perms = resolveBoardPerms(await loadBoardRules(boardId), user.id, can.manage(level));
  return { title: page.title, kolommen: invoerKolommen(parsed.data, perms.readOnlyColumns) };
}
export const regelKolommen = async (user: CurrentUser, boardId: string) => (await schrijfBord(user, boardId)).kolommen;

/** Een item op een bord, met datum en collega's. Mist er iets of kan iemand er niet bij, dan komt er niets en zegt de fout waarom. */
export async function maakRegelItem(user: CurrentUser, input: z.input<typeof regelItemInput>): Promise<{ id: string; title: string; boardTitle: string; url: string }> {
  const { boardId, title, deadline, people } = regelItemInput.parse(input);
  const wie = [...new Set(people)];
  const [page, bereik] = await Promise.all([schrijfBord(user, boardId), wie.length ? boardPeople(user, boardId) : []]);
  const { kolommen } = page;
  if (wie.length && !kolommen.persoon) throw new AccessError(t("eenRegel.geenKolom", { bord: page.title }));
  if (deadline && !kolommen.dag) throw new AccessError(t("eenRegel.geenDatum", { bord: page.title }));
  if (wie.some((id) => !bereik.some((p) => p.id === id))) throw new AccessError(t("eenRegel.nietIedereen", { bord: page.title }));
  const { createRow } = await import("./databases");
  const row = await createRow(user, boardId, { title, props: waardenUit({ deadline, personen: wie } as Parameters<typeof waardenUit>[0], kolommen) });
  return { id: row.id, title, boardTitle: page.title, url: `/p/${boardId}?item=${row.id}` };
}
