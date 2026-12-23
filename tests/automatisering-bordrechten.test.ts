import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRuns, pages } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runButton, saveAutomation } from "@/lib/automations";
import { setBoardRule } from "@/lib/boards";
import { createDatabase, createRow, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import type { DbSchema } from "@/lib/db-model";

/** Een automatisering werkt met de kolom- en groeprechten van wie hem het laatst opsloeg. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `abr-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, doel: string;
let groepen: { id: string; open: string; intern: string };

beforeAll(async () => {
  [ann, bob] = [await cu("Ann"), await cu("Bob")];
  const metKolom = async (u: CurrentUser, title: string) => {
    const id = (await createDatabase(u, { spaceId: (await ensurePrivateSpace(u)).id }, { title, template: "bord" })).id;
    const schema = (await getDatabase(u, id)).schema as DbSchema;
    await saveSchema(u, id, { ...schema, properties: [...schema.properties, { id: "marge", name: "Marge", type: "text" }] }, schema);
    return id;
  };
  board = await metKolom(ann, "Campagnes");
  doel = await metKolom(bob, "Eigen bord");
  await sharePage(ann, board, bob.id, "edit");
  const schema = (await getDatabase(ann, board)).schema as DbSchema;
  const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  groepen = { id: gp.id, open: gp.options![0].id, intern: gp.options![1].id };
  await setBoardRule(ann, board, { targetType: "column", targetId: "marge", viewers: [ann.id], editors: null });
  await setBoardRule(ann, board, { targetType: "group", targetId: groepen.intern, viewers: [ann.id], editors: null });
});

const knop = (user: CurrentUser) =>
  saveAutomation(user, board, {
    name: `Knop van ${user.name}`,
    trigger: { type: "button", label: "Neem over" },
    actions: [{ type: "createItem", boardId: user.id === bob.id ? doel : board, name: `${user.name}: {item} [{kolom:Marge}]`, copyValues: true }],
  });
const gemaakt = async (boardId: string, begin: string) =>
  (await db.select({ title: pages.title, props: pages.props }).from(pages).where(eq(pages.parentId, boardId))).filter((r) => r.title.startsWith(begin));

describe("automatisering volgt de rechten van de maker", () => {
  it("gebruikt alleen kolommen die de maker ziet", async () => {
    const item = await createRow(ann, board, { title: "Zomer", props: { marge: "42", [groepen.id]: groepen.open } });
    await runButton(ann, (await knop(bob)).id, item.id);
    const [kopie] = await gemaakt(doel, "Bob:");
    expect(kopie.title).toBe("Bob: Zomer []");
    expect((kopie.props as Record<string, unknown>).marge).toBeUndefined();

    // Wie volledige toegang heeft, houdt alles.
    await runButton(ann, (await knop(ann)).id, item.id);
    const [eigen] = await gemaakt(board, "Ann:");
    expect(eigen.title).toBe("Ann: Zomer [42]");
    expect((eigen.props as Record<string, unknown>).marge).toBe("42");
  });

  it("slaat items over in een groep die de maker niet ziet", async () => {
    const { id } = await saveAutomation(bob, board, {
      name: "Nieuwe naam",
      trigger: { type: "nameChanged" },
      actions: [{ type: "createItem", boardId: doel, name: "Kopie: {item}" }],
    });
    const intern = await createRow(ann, board, { title: "Intern", props: { [groepen.id]: groepen.intern } });
    const open = await createRow(ann, board, { title: "Open", props: { [groepen.id]: groepen.open } });
    await updateRow(ann, intern.id, { title: "Intern 2" });
    await updateRow(ann, open.id, { title: "Open 2" });
    expect((await gemaakt(doel, "Kopie:")).map((r) => r.title)).toEqual(["Kopie: Open 2"]);
    const runs = await db.select().from(automationRuns).where(eq(automationRuns.automationId, id));
    expect(runs.find((r) => r.rowId === intern.id)?.status).toBe("skipped");
    expect(runs.find((r) => r.rowId === open.id)?.status).toBe("ok");
  });
});
