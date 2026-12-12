import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { boardRules, users } from "@/db/schema";
import { AccessError, getPageAccess, loadBoardRules, pageAudience, type CurrentUser } from "./access";
import { isEmptyRule, type BoardRule } from "./board-model";
import { boardRuleInput, dbSchemaSchema } from "./db-validation";
import { type DbSchema } from "./db-model";
import { can } from "./permissions";

/**
 * Rechten binnen een bord beheren (zie src/lib/board-model.ts). Alleen wie volledige toegang tot het bord heeft,
 * ziet en wijzigt de regels.
 */
async function requireBoardManager(user: CurrentUser, boardId: string) {
  const access = await getPageAccess(user, boardId);
  if (access.page.kind !== "database") throw new AccessError("Dit is geen bord.");
  const schema = dbSchemaSchema.parse(access.page.dbSchema);
  if (!schema.board) throw new AccessError("Dit is geen bord. Rechten per kolom en groep bestaan alleen op borden.");
  if (!can.manage(access.level)) throw new AccessError("Alleen wie volledige toegang tot het bord heeft, beheert wie wat ziet.");
  if (access.page.deletedAt) throw new AccessError("Dit bord staat in de prullenbak. Zet het eerst terug.");
  return { access, schema };
}

export interface BoardRuleView extends BoardRule {
  /** Naam van de kolom of groep. */
  targetName: string;
}

/** Wie het bord kan openen (leden van de ruimte en wie het gedeeld kreeg), om uit te kiezen. */
async function audience(boardId: string) {
  const ids = [...(await pageAudience(boardId))];
  if (!ids.length) return [];
  return db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, ids)).orderBy(asc(users.name));
}

function targetName(schema: DbSchema, r: Pick<BoardRule, "targetType" | "targetId">) {
  if (r.targetType === "column") return schema.properties.find((p) => p.id === r.targetId)?.name ?? null;
  const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty);
  return gp?.options?.find((o) => o.id === r.targetId)?.name ?? null;
}

export async function getBoardRules(user: CurrentUser, boardId: string) {
  const { schema } = await requireBoardManager(user, boardId);
  const [rules, people] = await Promise.all([loadBoardRules(boardId), audience(boardId)]);
  return {
    rules: rules.flatMap((r) => {
      const name = targetName(schema, r);
      // Regels van een kolom of groep die niet meer bestaat, tonen we niet.
      return name === null ? [] : [{ ...r, targetName: name } satisfies BoardRuleView];
    }),
    /** Wie het bord kan openen. Wie hier niet tussen staat, moet je eerst het bord delen. */
    people,
  };
}

/** Eén regel zetten. viewers en editors null = geen beperking; beide null haalt de regel weg. */
export async function setBoardRule(user: CurrentUser, boardId: string, input: unknown) {
  const { schema } = await requireBoardManager(user, boardId);
  const rule = boardRuleInput.parse(input);
  if (rule.targetType === "column" && rule.targetId === schema.board!.groupProperty) {
    throw new AccessError("De kolom Groep kun je niet afschermen. Scherm in plaats daarvan de groepen zelf af.");
  }
  if (targetName(schema, rule) === null) throw new AccessError(rule.targetType === "column" ? "Deze kolom bestaat niet (meer)." : "Deze groep bestaat niet (meer).");

  const ids = [...new Set([...(rule.viewers ?? []), ...(rule.editors ?? [])])];
  if (ids.length) {
    const found = await db.select({ id: users.id }).from(users).where(inArray(users.id, ids));
    if (found.length !== ids.length) throw new AccessError("Een van de gekozen collega's bestaat niet.");
  }
  // Wie hem niet mag zien, kan hem ook niet aanpassen: dat houden we zo ook in de opslag.
  const viewers = rule.viewers ? [...new Set(rule.viewers)] : null;
  const editors = rule.editors ? [...new Set(rule.editors)].filter((id) => !viewers || viewers.includes(id)) : null;

  const key = and(eq(boardRules.pageId, boardId), eq(boardRules.targetType, rule.targetType), eq(boardRules.targetId, rule.targetId));
  if (isEmptyRule({ viewers, editors })) {
    await db.delete(boardRules).where(key);
  } else {
    await db
      .insert(boardRules)
      .values({ pageId: boardId, targetType: rule.targetType, targetId: rule.targetId, viewers, editors, updatedBy: user.id })
      .onConflictDoUpdate({
        target: [boardRules.pageId, boardRules.targetType, boardRules.targetId],
        set: { viewers, editors, updatedBy: user.id, updatedAt: new Date() },
      });
  }
  return { targetType: rule.targetType, targetId: rule.targetId, viewers, editors };
}
