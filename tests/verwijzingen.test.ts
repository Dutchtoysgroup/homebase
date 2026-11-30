import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createPage, ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { applyDocUpdate } from "@/lib/docs";
import { getBacklinks } from "@/lib/backlinks";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { FRAGMENT, toBase64 } from "@/lib/yjs-text";

let liv: CurrentUser, nikki: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `b-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `b-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
});

async function pageMention(targetId: string) {
  const { ServerBlockNoteEditor } = await import("@blocknote/server-util");
  const { getDocument } = await import("@blocknote/server-util/dom");
  const { editorSchema } = await import("@/components/editor/schema");
  const ed = ServerBlockNoteEditor.create({ schema: editorSchema }, getDocument());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const doc = ed.blocksToYDoc([{ type: "paragraph", content: ["Zie ", { type: "mention", props: { kind: "page", targetId, label: "Doel" } }] }] as any, FRAGMENT);
  return toBase64(Y.encodeStateAsUpdate(doc));
}

describe("verwijzingen", () => {
  it("vindt pagina's die verwijzen en rijen met een relatie, maar niets wat jij niet kunt openen", async () => {
    const space = { spaceId: (await ensurePrivateSpace(liv)).id };
    const target = await createPage(liv, { ...space, title: "Doel" });
    const source = await createPage(liv, { ...space, title: "Bron" });
    await applyDocUpdate(liv, source.id, await pageMention(target.id));

    // Een rij met een relatie naar een andere rij.
    const dbPage = await createDatabase(liv, space, { title: "Taken" });
    const schema = (await getDatabase(liv, dbPage.id)).schema;
    await saveSchema(liv, dbPage.id, { ...schema, properties: [...schema.properties, { id: "rel", name: "Hoort bij", type: "relation", relation: { databaseId: dbPage.id } }] });
    const a = await createRow(liv, dbPage.id, { title: "A" });
    await createRow(liv, dbPage.id, { title: "B", props: { rel: [a.id] } });

    expect((await getBacklinks(liv, target.id)).map((l) => [l.title, l.via])).toEqual([["Bron", "tekst"]]);
    expect((await getBacklinks(liv, a.id)).map((l) => [l.title, l.via])).toEqual([["B", "relatie"]]);

    // Nikki's eigen pagina verwijst naar Livs pagina? Dan ziet Liv die niet.
    const other = await createPage(nikki, { spaceId: (await ensurePrivateSpace(nikki)).id, title: "Geheim" });
    await applyDocUpdate(nikki, other.id, await pageMention(target.id));
    expect((await getBacklinks(liv, target.id)).map((l) => l.title)).toEqual(["Bron"]);
  });
});
