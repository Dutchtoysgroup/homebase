import "server-only";
import { AccessError, createPage, setPageIcon, type CurrentUser } from "./access";
import { createDatabase, getDatabaseInfo, saveSchema } from "./databases";
import { HUB_DEFS, HUB_TEMPLATES, formViewOf, hubBoardSchema, hubPageBlocks, type HubTemplateId } from "./hub-templates";

/**
 * Een hubsjabloon aanmaken (plan 4.9): een pagina met de borden van het sjabloon eronder, hun automatiseringen en
 * formulier, en op de pagina de deadlines, de stand van zaken, de formulieren en de borden. Met `only: "board"`
 * alleen het eerste bord (de galerij bij Nieuw bord).
 */
export interface CreateHubInput {
  template: HubTemplateId;
  spaceId?: string;
  parentId?: string | null;
  /** Naam van de pagina (of bij `only: "board"` van het bord). Standaard de naam uit het sjabloon. */
  title?: string;
  only?: "board";
}

export interface CreateHubResult {
  /** De hubpagina, of bij `only: "board"` het bord. */
  id: string;
  title: string;
  boards: { id: string; title: string }[];
  automations: number;
  /** Recepten die niet aan konden (zou niet moeten gebeuren; dan staat het hier bij). */
  skipped: string[];
}

export function hubTemplateList() {
  return HUB_TEMPLATES.map((id) => {
    const d = HUB_DEFS[id];
    return {
      id,
      name: d.name,
      icon: d.icon,
      description: d.description,
      boards: d.boards.map((b) => ({ title: b.title, groups: b.groups.map(([n]) => n), columns: ["Eigenaar", "Status", b.dateName ?? "Deadline", ...b.columns.map((c) => c.name), ...(b.waterfall ? ["Wacht op", "Wachttijd", "Mijlpaal"] : [])], waterfall: Boolean(b.waterfall), form: b.form?.title ?? null, recipes: b.recipes })),
    };
  });
}

async function makeBoard(user: CurrentUser, target: { spaceId?: string; parentId?: string | null }, def: (typeof HUB_DEFS)[HubTemplateId]["boards"][number], title: string) {
  const page = await createDatabase(user, target, { template: "bord", title });
  const base = (await getDatabaseInfo(user, page.id)).schema;
  const schema = hubBoardSchema(base, def, page.id);
  await saveSchema(user, page.id, schema);
  const { addRecipe } = await import("./automations");
  let automations = 0;
  const skipped: string[] = [];
  for (const r of def.recipes) {
    try {
      await addRecipe(user, page.id, r);
      automations++;
    } catch (e) {
      if (!(e instanceof AccessError)) throw e;
      skipped.push(`${title}: ${r}`);
    }
  }
  const form = formViewOf(schema);
  return { id: page.id, title, formViewId: form?.id ?? null, formTitle: form?.form?.title ?? null, automations, skipped };
}

/**
 * De borden van een hubsjabloon onder een pagina die er al is, met de blokken voor die pagina. De blokken zet de aanroeper
 * erin: de browser zelf als de pagina daar open staat (dan is het één stap terug), anders `writeContent`.
 */
export async function hubOnPage(user: CurrentUser, pageId: string, template: HubTemplateId) {
  const def = HUB_DEFS[template];
  const boards = [];
  for (const b of def.boards) boards.push(await makeBoard(user, { parentId: pageId }, b, b.title));
  return { boards, blocks: hubPageBlocks(def, boards) };
}

export async function createHub(user: CurrentUser, input: CreateHubInput): Promise<CreateHubResult> {
  const def = HUB_DEFS[input.template];
  if (!def) throw new AccessError("Dit sjabloon bestaat niet.");
  const title = input.title?.trim().slice(0, 200);
  const target = { spaceId: input.spaceId, parentId: input.parentId ?? null };

  if (input.only === "board") {
    const b = await makeBoard(user, target, def.boards[0], title || def.boards[0].title);
    return { id: b.id, title: b.title, boards: [{ id: b.id, title: b.title }], automations: b.automations, skipped: b.skipped };
  }

  const page = await createPage(user, { ...target, title: title || def.name });
  await setPageIcon(user, page.id, def.icon);
  const { boards, blocks } = await hubOnPage(user, page.id, input.template);
  const { writeContent } = await import("./api/content");
  await writeContent(user, page.id, { blocks, mode: "replace" });
  return {
    id: page.id,
    title: page.title,
    boards: boards.map((b) => ({ id: b.id, title: b.title })),
    automations: boards.reduce((n, b) => n + b.automations, 0),
    skipped: boards.flatMap((b) => b.skipped),
  };
}
