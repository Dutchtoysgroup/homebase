"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { packBoard, packRelated, packRows } from "@/lib/board-transfer";
import { MAX_TASK_CHIPS } from "@/lib/task-chip-model";
import { MAX_DASHBOARD_BOARDS } from "@/lib/dashboard-model";
import { changedList, listSnapshot } from "@/lib/list-snapshot";
import { COLORS } from "@/lib/db-model";
import type { PropValue } from "@/lib/db-model";
import type { CellChange } from "@/lib/undo-model";
import type { Opdracht } from "@/lib/invoer-tekst";
import { personalDatabases, type PersonalDatabases } from "@/lib/personal";
import { users } from "@/db/schema";
import { signIn, signOut } from "@/auth";
import { requireRealUser, requireUser } from "@/lib/session";
import * as access from "@/lib/access";
import * as admin from "@/lib/admin";
import * as docs from "@/lib/docs";
import * as dbs from "@/lib/databases";
import * as sharedSpaces from "@/lib/spaces";
import { DB_TEMPLATES } from "@/lib/db-templates";
import { PAGE_TEMPLATES } from "@/lib/page-templates";
import { mentionTargets, searchPages } from "@/lib/search";
import { t } from "@/lib/teksten";

const id = z.uuid();
const grantLevel = z.enum(["read", "comment", "edit", "full"]);

function str(form: FormData, key: string) {
  return String(form.get(key) ?? "");
}

// --- Inloggen -------------------------------------------------------------------------------

/** Inloggen met Microsoft (Auth.js-provider microsoft-entra-id). `next` = terugkeeradres, bijvoorbeeld /desktop/login?…. */
export async function loginMicrosoft(form?: FormData) {
  const { safeNext } = await import("@/lib/sso");
  await signIn("microsoft-entra-id", { redirectTo: safeNext(form ? str(form, "next") : null) ?? "/" });
}

export async function loginDev(form: FormData) {
  const { safeNext } = await import("@/lib/sso");
  await signIn("dev", { email: str(form, "email"), redirectTo: safeNext(str(form, "next")) ?? "/" });
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}

export async function acceptPrivacy() {
  const user = await requireUser({ allowWithoutPrivacy: true });
  await db.update(users).set({ privacyAcceptedAt: new Date() }).where(eq(users.id, user.id));
  // De browser onthoudt dat elk scherm nog naar deze pagina doorstuurde; zonder dit bleef "Begrepen" soms hier staan.
  revalidatePath("/", "layout");
  redirect("/mijn-werk");
}

// --- Pagina's -------------------------------------------------------------------------------

/** Nieuwe pagina zonder doorverwijzing (F6): de knop zet hem meteen in de zijbalk en opent hem met het id dat hier terugkomt. */
export async function createPageAction(target: { spaceId?: string | null; parentId?: string | null }) {
  const user = await requireUser();
  const parentId = target.parentId ? id.parse(target.parentId) : null;
  // Zonder plek (Ctrl+K, Nieuwe pagina): in je eigen privé-ruimte.
  const spaceId = target.spaceId ? id.parse(target.spaceId) : parentId ? undefined : (await access.ensurePrivateSpace(user)).id;
  const page = await access.createPage(user, { parentId, spaceId });
  revalidatePath("/", "layout");
  return { id: page.id };
}

export async function saveTitle(pageId: string, title: string) {
  const user = await requireUser();
  await access.renamePage(user, id.parse(pageId), z.string().max(300).parse(title));
  revalidatePath("/", "layout");
}

const cellValues = z.object({ title: z.string().max(300).optional(), props: z.record(z.string(), z.unknown()) });

/** Een wijziging uit het itempaneel of aan een titel terugdraaien; wat een ander intussen wijzigde, blijft staan. */
export async function revertFieldsAction(change: CellChange) {
  const user = await requireUser();
  const c = z.object({ rowId: id, before: cellValues, after: cellValues }).parse(change) as CellChange;
  const r = await (await import("@/lib/veld-terug")).revertFields(user, c);
  if (r.patch?.title !== undefined) revalidatePath("/", "layout");
  return r;
}

export async function savePageIcon(pageId: string, icon: string | null) {
  const user = await requireUser();
  await access.setPageIcon(user, id.parse(pageId), icon === null ? null : z.string().max(16).parse(icon));
  revalidatePath("/", "layout");
}

// --- Editor (Yjs) ---------------------------------------------------------------------------

const b64 = z.string().max(14_000_000).regex(/^[A-Za-z0-9+/=]*$/);

export async function pushDocUpdate(pageId: string, update: string) {
  const user = await requireUser();
  await docs.applyDocUpdate(user, id.parse(pageId), b64.parse(update));
}

export async function pullDocUpdates(pageId: string, stateVector: string | null, editing: boolean, knownUpdatedAt?: string | null) {
  const user = await requireUser();
  return docs.pullDoc(
    user,
    id.parse(pageId),
    stateVector === null ? null : b64.parse(stateVector),
    Boolean(editing),
    knownUpdatedAt ? z.string().max(40).parse(knownUpdatedAt) : null,
  );
}

/** TickTick-weergave: een notitie openen in de editor rechts. */
export async function openNote(pageId: string, withLinks = false, shared = false) {
  const user = await requireUser();
  const note = await docs.openNote(user, id.parse(pageId), withLinks === true, shared === true);
  return { ...note, userName: user.name, userId: user.id };
}

/** Itempaneel (?item=), met de inhoud voor het tabblad dat opengaat. */
export async function getItemPanel(rowId: string, tab?: "updates" | "document") {
  const user = await requireUser();
  try {
    const item = await dbs.itemPanel(user, id.parse(rowId), tab === "updates" || tab === "document" ? tab : undefined);
    // Het item is open: een toewijzing of deelmelding erover is gelezen (besluit 1). Na de rechtencontrole hierboven.
    const readNotifications = await (await import("@/lib/notifications")).markReadOnPage(user, rowId, "opened");
    return { ok: true as const, readNotifications, item: { ...item, ctx: { ...item.ctx, related: packRelated(item.ctx.related) } } };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Itempaneel en losse pagina (#51): de subtaken van een to-do opnieuw ophalen. null = hier horen geen subtaken. */
export async function getSubtasks(rowId: string) {
  const user = await requireUser();
  return (await import("@/lib/notes")).subtasksOf(user, id.parse(rowId));
}

/** Een subtaak erbij, met dezelfde tekst als in Notities & taken: "Dozen halen morgen !!". */
export async function addSubtaskAction(parentId: string, invoer: string | Opdracht) {
  const user = await requireUser();
  const regel = await ontleed(typeof invoer === "string" ? invoer.trim() : invoer);
  if (!regel.titel.trim()) return { ok: false as const, error: "Typ eerst wat je wilt doen." };
  try {
    const row = await (await import("@/lib/notes")).addSubtask(user, id.parse(parentId), {
      title: regel.titel,
      deadline: regel.deadline,
      ...(regel.prioriteit ? { priority: regel.prioriteit } : {}),
      ...(regel.herhaling ? { repeat: regel.herhaling } : {}),
    });
    return { ok: true as const, id: row.id };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/**
 * Snelle invoer (bouwsteen F5): tekst ontleedt de server zelf; de invoerregel stuurt wat zijn chips lieten zien, zodat
 * een stukje dat je weer tekst maakte ook tekst blijft.
 */
const opdrachtInput = z.object({
  titel: z.string().trim().min(1).max(300),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).nullable(),
  prioriteit: z.enum(["hoog", "middel", "laag"]).nullable(),
  herhaling: z.string().max(120).nullable(),
});
async function ontleed(invoer: string | Opdracht): Promise<Opdracht> {
  if (typeof invoer !== "string") return opdrachtInput.parse(invoer);
  const { parseLine } = await import("@/lib/invoer-model");
  const { opdrachtVan } = await import("@/lib/invoer-tekst");
  const { localParts } = await import("@/lib/automation-model");
  const nu = localParts(new Date());
  return opdrachtVan(parseLine(z.string().min(1).max(300).parse(invoer), { vandaag: nu.day, nu: nu.time }));
}

/** Itempaneel: een subitem toevoegen (zet de subitems de eerste keer aan). */
export async function addSubitemAction(parentId: string, title: string) {
  const user = await requireUser();
  try {
    const row = await dbs.addSubitem(user, id.parse(parentId), { title: z.string().min(1).max(300).parse(title) });
    return { ok: true as const, id: row.id };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Mijn werk: alles opnieuw ophalen (na afvinken of snel invoeren). */
export async function getMyWork(withFinished = false, taskVersion?: string, finishedVersion?: string) {
  const user = await requireUser();
  if (withFinished === true) {
    const { tasks, finished } = await dbs.myWorkOverview(user);
    return { tasks: changedList(tasks, taskVersion), finished: finished && changedList(finished, finishedVersion) };
  }
  return { tasks: changedList(await dbs.myTasks(user, { withImpact: true }), taskVersion), finished: undefined };
}

/** Mijn werk (#55): wat je de afgelopen 14 dagen afrondde (Vandaag klaar en Afgelopen 14 dagen). */
export async function getMyFinished(version?: string) {
  const user = await requireUser();
  return changedList(await dbs.myFinishedWork(user, 14), version);
}

/**
 * Mijn werk en het itempaneel (1.60): de deadline verzetten. Altijd in het echte deadlineveld (bij notities Deadline,
 * op een bord de deadlinekolom), met behoud van een eventuele tijd.
 */
export async function rescheduleMyWork(rowId: string, day: string) {
  const user = await requireUser();
  try {
    await dbs.rescheduleTask(user, id.parse(rowId), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(day));
    revalidatePath("/mijn-werk");
    return { ok: true as const };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

const myWorkPatch = z
  .object({
    priority: z.number().int().min(0).max(3),
    repeat: z.string().max(200).nullable(),
    list: z.string().min(1).max(60),
    deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).nullable(),
  })
  .partial()
  .strict();

/**
 * Mijn werk: prioriteit, herhalen, lijst (optie-id) of deadline van een to-do of item aanpassen. Een to-do zonder lijst
 * die zijn datum kwijtraakt, gaat naar je eerste takenlijst; anders zou hij een notitie worden en uit Mijn werk vallen.
 */
export async function updateMyWork(pageId: string, patch: z.infer<typeof myWorkPatch>) {
  const user = await requireUser();
  const rowId = id.parse(pageId);
  const { priority, ...rest } = myWorkPatch.parse(patch);
  const notes = await import("@/lib/notes");
  try {
    const list = rest.deadline === null && rest.list === undefined ? await notes.listForUndatedTodo(user, rowId) : undefined;
    await notes.updateNote(user, { id: rowId, ...rest, ...(list ? { list } : {}), ...(priority === undefined ? {} : { priority: (["geen", "laag", "middel", "hoog"] as const)[priority] }) });
    revalidatePath("/mijn-werk");
    return { ok: true as const };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Mijn werk: alles wat te laat is in één keer verzetten. Eén bulkactie in het log; wat niet mag, blijft staan. */
export async function moveMyWork(changes: { id: string; day: string }[]) {
  const user = await requireUser();
  const list = z.array(z.object({ id, day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).max(200).parse(changes);
  const { withActivityBatch } = await import("@/lib/activity-batch");
  const moved: string[] = [];
  await withActivityBatch(async () => {
    for (const c of list) {
      try {
        await dbs.rescheduleTask(user, c.id, c.day);
        moved.push(c.id);
      } catch (e) {
        if (!(e instanceof access.AccessError)) throw e;
      }
    }
  });
  revalidatePath("/mijn-werk");
  return { moved };
}

/** Jouw herinnering op meer taken tegelijk zetten of weghalen (null). Alleen voor jou; op het bord verandert niets. */
export async function remindMyWork(changes: { id: string; at: string | null }[]) {
  const user = await requireUser();
  const list = z.array(z.object({ id, at: z.string().max(20).nullable() })).max(200).parse(changes);
  const { setReminder } = await import("@/lib/reminders");
  const set: string[] = [];
  for (const c of list) {
    try {
      await setReminder(user, c.id, c.at);
      set.push(c.id);
    } catch (e) {
      if (!(e instanceof access.AccessError)) throw e;
    }
  }
  return { set };
}

const taskListColor = z.enum(COLORS);

/** Mijn werk: een takenlijst maken (zonder id), hernoemen of een andere kleur geven. */
export async function saveTaskListAction(input: { id?: string; name?: string; color?: string }) {
  const user = await requireUser();
  const parsed = z.object({ id: z.string().max(60).optional(), name: z.string().max(200).optional(), color: taskListColor.optional() }).strict().parse(input);
  try {
    return { ok: true as const, ...(await (await import("@/lib/takenlijsten")).saveTaskList(user, parsed)) };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Mijn werk: een takenlijst verwijderen; de to-do's verhuizen naar je eerste andere takenlijst. */
export async function deleteTaskListAction(listId: string) {
  const user = await requireUser();
  try {
    return { ok: true as const, ...(await (await import("@/lib/takenlijsten")).deleteTaskList(user, z.string().min(1).max(60).parse(listId))) };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Het verwijderen van een takenlijst ongedaan maken. */
export async function restoreTaskListAction(undo: import("@/lib/takenlijsten").DeletedTaskList) {
  const user = await requireUser();
  const parsed = z
    .object({
      option: z.object({ id: z.string().min(1).max(60), name: z.string().min(1).max(100), color: taskListColor, folder: z.string().max(60).optional(), view: z.enum(["list", "board", "calendar"]).optional() }),
      index: z.number().int().min(0).max(1000),
      to: z.string().min(1).max(60),
      rows: z.array(id).max(10_000),
    })
    .parse(undo);
  try {
    return { ok: true as const, ...(await (await import("@/lib/takenlijsten")).restoreTaskList(user, parsed)) };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Mijn dag (1.60): je eigen lijst voor vandaag opslaan (ids in jouw volgorde). */
export async function setDayPlanAction(ids: string[], day: string) {
  const user = await requireUser();
  const { setDayPlan } = await import("@/lib/day-plan");
  return setDayPlan(user, z.array(id).max(100).parse(ids), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(day));
}

/**
 * Mijn werk: snel een to-do erbij (tekst zoals "Briefing sturen morgen !!"). Met `itemId` hoort de to-do bij dat item
 * op een bord (1.50); alleen jij ziet hem. Met `myDay` (de dag van de browser) komt een to-do zonder datum op Mijn dag
 * (besluit 10 en 42), zodat hij nooit in het dichte vak Zonder datum verdwijnt. Het antwoord zegt wat er herkend is.
 */
export async function quickAddMyWork(invoer: string | Opdracht, itemId?: string, refresh = false, options: { myDay?: string | null; list?: string } = {}) {
  const user = await requireUser();
  const { localParts } = await import("@/lib/automation-model");
  const today = localParts(new Date()).day;
  const { titel, deadline, prioriteit: priority, herhaling } = await ontleed(invoer);
  if (!titel.trim()) return { ok: false as const, error: "Typ eerst wat je wilt doen." };
  const day = deadline?.slice(0, 10) ?? null;
  const notes = await import("@/lib/notes");
  let row: { id: string };
  try {
    row = itemId
      ? await notes.addTodoForItem(user, id.parse(itemId), titel, deadline, { priority: priority ?? undefined, repeat: herhaling })
      : await notes.quickAddTask(user, titel, deadline, undefined, priority ?? undefined, herhaling);
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
  // Mijn werk staat op één lijst: de nieuwe to-do hoort daarin. Lukt dat niet, dan staat hij wel gewoon opgeslagen.
  const listed = options.list
    ? await notes.updateNote(user, { id: row.id, list: z.string().max(60).parse(options.list) }).then(() => true, () => false)
    : false;
  let planned = false;
  if (!day && !itemId && options.myDay) {
    const plan = await (await import("@/lib/day-plan")).addToDayPlan(user, row.id, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(options.myDay)).catch(() => null);
    planned = Boolean(plan?.ids.includes(row.id));
  }
  // Mijn werk krijgt de bijgewerkte lijst meteen. Het commandopalet heeft alleen het id nodig.
  // Een mislukte verversing mag de al opgeslagen to-do niet als mislukt laten zien.
  const tasks = refresh === true ? await dbs.myTasks(user, { withImpact: true }).catch(() => null) : null;
  return { ok: true as const, id: row.id, title: titel, day, deadline, today, priority, planned, listed, tasks: tasks && listSnapshot(tasks) };
}

/** Ongedaan maken van een nieuwe to-do uit Mijn werk: echt weg (naar de prullenbak) en van Mijn dag af. */
export async function undoQuickAddMyWork(rowId: string, myDay?: string) {
  const user = await requireUser();
  const pageId = id.parse(rowId);
  try {
    await dbs.deleteRow(user, pageId);
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
  if (myDay) await (await import("@/lib/day-plan")).removeFromDayPlan(user, pageId, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(myDay)).catch(() => null);
  return { ok: true as const };
}

/** Eén to-do of item op Mijn dag zetten (of eraf), zonder de rest van je lijst mee te sturen. */
export async function mijnDagAction(rowId: string, aan: boolean, day: string) {
  const user = await requireUser();
  const pageId = id.parse(rowId);
  const dag = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(day);
  const plan = await import("@/lib/day-plan");
  try {
    if (!aan) return { ok: true as const, al: false, ids: (await plan.removeFromDayPlan(user, pageId, dag)).ids };
    if (!(await dbs.myTasks(user)).some((x) => x.id === pageId)) return { ok: false as const, error: t("mijnDag.nietVanJou") };
    const nu = await plan.getDayPlan(user);
    const al = nu?.day === dag && nu.ids.includes(pageId);
    return { ok: true as const, al, ids: (await plan.addToDayPlan(user, pageId, dag)).ids };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Eén regel (Labs): de borden waar je iets op mag zetten en je collega's, voor # en @. */
export async function regelBronAction() {
  const user = await requireUser();
  await (await import("@/lib/labs")).vereisLab(user, "een-regel");
  return (await import("@/lib/een-regel")).regelBron(user);
}

/** Eén regel: van deze borden (die jij ziet) die waar een collega ook bij kan. */
export async function bordenMetAction(persoon: string, borden: string[]): Promise<string[]> {
  const user = await requireUser();
  await (await import("@/lib/labs")).vereisLab(user, "een-regel");
  return (await import("@/lib/een-regel")).bordenMet(user, id.parse(persoon), z.array(z.uuid()).max(500).parse(borden));
}

/** Ctrl+K op een bord: wat een regel daar kan invullen (datum, @naam) en de groepen. */
export async function bordInvoerAction(boardId: string) {
  const user = await requireUser();
  return (await import("@/lib/een-regel")).bordInvoer(user, id.parse(boardId)).catch((e) => {
    if (e instanceof access.AccessError) return null;
    throw e;
  });
}

/**
 * Een item maken uit één regel (Mijn werk, Snel vastleggen en Ctrl+K). De server controleert het bord, de kolommen en of
 * iedereen erbij kan opnieuw. Niet achter Labs: het is hetzelfde als een item op een bord zetten.
 */
export async function maakRegelItemAction(input: { boardId: string; title: string; deadline: string | null; people: string[]; groupId?: string | null }) {
  const user = await requireUser();
  try {
    return { ok: true as const, ...(await (await import("@/lib/een-regel")).maakRegelItem(user, input)) };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Mijn werk: de naam van een to-do of item aanpassen, direct in de lijst. */
export async function renameMyWork(pageId: string, title: string) {
  const user = await requireUser();
  const value = z.string().trim().min(1).max(500).parse(title);
  try {
    await (await import("@/lib/notes")).updateNote(user, { id: id.parse(pageId), title: value });
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
  return { ok: true as const };
}

/** To-do's bij een item (1.50): een eigen to-do bij een item zetten, of eraf halen (itemId null). */
export async function setTodoItem(todoId: string, itemId: string | null) {
  const user = await requireUser();
  try {
    const r = await (await import("@/lib/notes")).setTodoItem(user, id.parse(todoId), itemId === null ? null : id.parse(itemId));
    return { ok: true as const, item: r.item };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Items om een to-do bij te zetten: zoeken op naam (leeg = de items die aan jou zijn toegewezen). */
export async function findItemsForTodo(query: string) {
  const user = await requireUser();
  return (await import("@/lib/notes")).itemsForTodo(user, z.string().max(200).parse(query));
}

/** R38: wat afvinken verder doet (andere eigenaren, open subitems), om vooraf te vragen. */
export async function completionCheck(pageId: string) {
  const user = await requireUser();
  const { completionWarnings, completionMessage } = await import("@/lib/completion");
  const w = await completionWarnings(user, id.parse(pageId));
  return { message: completionMessage(w), doneOptions: w.doneOptions, choices: w.choices };
}

/** Notities & taken: afvinken; een herhalende taak schuift door naar de volgende keer. */
export async function completeNoteTask(pageId: string, doneOption?: string) {
  const user = await requireUser();
  return (await import("@/lib/notes")).completeNote(user, id.parse(pageId), { doneOption: doneOption === undefined ? undefined : z.string().max(200).parse(doneOption) });
}

/** Notities & taken: afvinken terugdraaien (de knop in de melding "Taak voltooid"). */
export async function undoCompleteNoteTask(pageId: string, undo: { status?: string | null; copyId?: string; due?: string | null; reminder?: string | null; shift?: number }) {
  const user = await requireUser();
  const when = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).nullable().optional();
  const parsed = z
    .object({ status: z.string().max(60).nullable().optional(), copyId: id.optional(), due: when, reminder: when, shift: z.number().int().min(-4000).max(4000).optional() })
    .strict()
    .parse(undo);
  return (await import("@/lib/notes")).undoCompleteNote(user, id.parse(pageId), parsed);
}

/** Mijn werk: afgerond werk weer openzetten, met de status die het had. */
export async function reopenTaskAction(pageId: string) {
  const user = await requireUser();
  return (await import("@/lib/notes")).reopenTask(user, id.parse(pageId));
}

/** Je persoonlijke herinnering op een taak, notitie of item (R8). null haalt hem weg. */
export async function setReminderAction(pageId: string, at: string | null) {
  const user = await requireUser();
  return (await import("@/lib/reminders")).setReminder(user, id.parse(pageId), at === null ? null : z.string().max(20).parse(at));
}

/** Al je herinneringen (rij-id → tijdstip), voor Notities & taken en het itempaneel. */
export async function myRemindersAction(pageIds?: string[]) {
  const user = await requireUser();
  return (await import("@/lib/reminders")).remindersFor(user.id, pageIds ? z.array(id).max(2000).parse(pageIds) : undefined);
}

export async function findMentionTargets(query: string, pageId?: string, opts: { anyone?: boolean } = {}) {
  const user = await requireUser();
  return mentionTargets(user, z.string().max(100).parse(query), pageId ? id.parse(pageId) : undefined, { anyone: opts.anyone === true });
}

/** Slim verwijzen (Labs): het menu achter @ en [[, met wat recent is en een nieuwe pagina. */
export async function verwijsMenuAction(query: string, pageId: string, anyone: boolean) {
  const user = await requireUser();
  await (await import("@/lib/labs")).vereisLab(user, "slim-verwijzen");
  return (await import("@/lib/verwijzen")).verwijsMenu(user, z.string().max(100).parse(query), id.parse(pageId), { anyone: anyone === true });
}

export async function maakVerwezenPaginaAction(pageId: string, titel: string) {
  const user = await requireUser();
  return menuAction(async () => {
    await (await import("@/lib/labs")).vereisLab(user, "slim-verwijzen");
    return (await import("@/lib/verwijzen")).maakVerwezenPagina(user, id.parse(pageId), z.string().trim().min(1).max(100).parse(titel));
  });
}

export async function verwijzingKaartAction(pageId: string) {
  const user = await requireUser();
  return (await import("@/lib/verwijzen")).verwijzingKaart(user, id.parse(pageId));
}

// --- Actiepunten uit notities (4.4) ---------------------------------------------------------

/** Eén regel met een vinkje wordt een to-do of een item (Ctrl+Enter in de editor). */
export async function makeActionItem(sourcePageId: string, line: { text: string; people?: string[]; pages?: string[] }) {
  const user = await requireUser();
  const parsed = z
    .object({ text: z.string().max(1000), people: z.array(id).max(20).optional(), pages: z.array(id).max(20).optional() })
    .parse(line);
  try {
    const r = await (await import("@/lib/action-items")).createActionItem(user, id.parse(sourcePageId), parsed);
    return { ok: true as const, ...r };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** De live chips: hoe de taken er nu voor staan. */
export async function taskChipsAction(ids: string[]) {
  const user = await requireUser();
  return (await import("@/lib/action-items")).taskChips(user, z.array(id).max(MAX_TASK_CHIPS).parse(ids));
}

/** Het menu achter #: borden en databases waar je een item op kunt zetten. */
export async function findBoardTargets(query: string) {
  const user = await requireUser();
  return (await import("@/lib/action-items")).boardTargets(user, z.string().max(100).parse(query));
}

/** Het chipje bij een regel (besluit 43): het bord dat we voorstellen, of met `genoemd` het bord dat in de regel staat. */
export async function actieDoelAction(sourcePageId: string, opts: { genoemd?: string[]; opPagina?: string[]; laatste?: string | null }) {
  const user = await requireUser();
  const o = z.object({ genoemd: z.array(id).max(20).optional(), opPagina: z.array(id).max(50).optional(), laatste: id.nullish() }).parse(opts);
  const m = await import("@/lib/action-items");
  return o.genoemd ? m.bordDoel(user, o.genoemd, true) : m.voorgesteldBord(user, id.parse(sourcePageId), o.opPagina ?? [], o.laatste ?? null);
}

/** Het vinkje in een chip: afvinken (een herhalende taak schuift door) of weer openzetten. */
export async function setTaskDone(pageId: string, done: boolean) {
  const user = await requireUser();
  try {
    await (await import("@/lib/notes")).updateNote(user, { id: id.parse(pageId), done: Boolean(done) });
    return { ok: true as const };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false as const, error: e.message };
    throw e;
  }
}

/** Uiterlijk (#49): licht of donker en het kleurschema. */
export async function saveAppearanceAction(patch: { theme?: string; colorScheme?: string }) {
  const user = await requireUser();
  const { COLOR_SCHEMES, THEMES } = await import("@/lib/theme");
  const parsed = z.object({ theme: z.enum(THEMES).optional(), colorScheme: z.enum(COLOR_SCHEMES).optional() }).strict().parse(patch);
  await (await import("@/lib/settings")).setSettings(user, parsed);
  revalidatePath("/", "layout");
}

export async function saveSettings(form: FormData) {
  const user = await requireUser();
  const { setSettings, parseUpdateReminder, parseDigest } = await import("@/lib/settings");
  await setSettings(user, {
    narrowPages: form.get("narrowPages") === "on",
    updateReminder: parseUpdateReminder(form.get("updateReminder")),
    deadlineReminders: form.get("deadlineReminders") === "on",
    reminderEmail: form.get("reminderEmail") === "on",
    deadlineMail: (await import("@/lib/digest-model")).parseDeadlineMail(form.get("deadlineMail")),
    digest: parseDigest(form.get("digest")),
    showAssigned: form.get("showAssigned") === "on",
  });
  // Meldingen per mail (R12): alleen als het formulier die vakjes had.
  if (form.get("notificationMailForm") === "1") {
    const { MAIL_KINDS, PUSH_KINDS } = await import("@/lib/notification-mail-model");
    const mail = await import("@/lib/notification-mail");
    await mail.setNotificationMail(user, Object.fromEntries(MAIL_KINDS.map((k) => [k, form.get(`mail_${k}`) === "on"])));
    await mail.setNotificationPush(user, Object.fromEntries(PUSH_KINDS.map((k) => [k, form.get(`push_${k}`) === "on"])));
  }
  revalidatePath("/", "layout");
}

/** De afmeldlink onder een meldingenmail (R12): één soort aan of uit. */
export async function setNotificationMailKindAction(form: FormData) {
  const user = await requireUser();
  const { isMailKind } = await import("@/lib/notification-mail-model");
  const kind = str(form, "kind");
  if (!isMailKind(kind)) return;
  await (await import("@/lib/notification-mail")).setNotificationMail(user, { [kind]: str(form, "on") === "true" });
  revalidatePath("/instellingen");
  revalidatePath("/mail/uit/[soort]", "page");
}

/** Notities & taken: taken van borden en gedeelde databases wel of niet tonen. */
export async function setShowAssigned(show: boolean) {
  const user = await requireUser();
  await (await import("@/lib/settings")).setSettings(user, { showAssigned: Boolean(show) });
  revalidatePath("/notities");
}

/** Notities & taken: een toegewezen taak (bord of gedeelde database) verzetten of hernoemen. */
export async function updateAssignedTask(pageId: string, patch: { deadline?: string | null; title?: string }) {
  const user = await requireUser();
  const deadline = patch.deadline === undefined || patch.deadline === null ? patch.deadline : day.parse(patch.deadline.slice(0, 10)) + patch.deadline.slice(10, 16);
  const title = patch.title === undefined ? undefined : z.string().max(300).parse(patch.title);
  return (await import("@/lib/notes")).updateNote(user, { id: id.parse(pageId), deadline, title });
}

/** Notities & taken: de gedeelde notities opnieuw ophalen (met jou gedeeld, en door jou gedeeld). */
export async function getSharedNotes() {
  return sharedWithPreviews(await requireUser());
}

async function sharedWithPreviews(user: access.CurrentUser, personal?: PersonalDatabases) {
  const lib = await import("@/lib/notes");
  const shared = await lib.sharedNotes(user, personal);
  const { rowPreviews } = await import("@/lib/databases");
  return { ...shared, previews: await rowPreviews(shared.items.map((i) => i.id)) };
}

/** Notities: zoeken in de hele tekst; per gevonden notitie de zin waarin het staat. */
export async function searchNotesAction(query: string) {
  const user = await requireUser();
  return (await import("@/lib/notes")).searchNotes(user, z.string().max(200).parse(query));
}

/** Notities: een nieuwe notitie uit een vast of eigen sjabloon, in de lijst (en met het label) die open staat. */
export async function noteFromTemplateAction(databaseId: string, template: string, props: unknown) {
  const user = await requireUser();
  return commentAction(async () => {
    const row = await (await import("@/lib/notes")).noteFromTemplate(user, id.parse(databaseId), z.string().min(1).max(40).parse(template), z.record(z.string().max(40), z.unknown()).parse(props));
    return { id: row.id };
  });
}

/** Notities & taken: de toegewezen taken opnieuw ophalen (borden en gedeelde databases). */
export async function getAssignedTasks(previous?: string) {
  const user = await requireUser();
  return assignedForNotes(user, await personalDatabases(user), previous);
}

async function assignedForNotes(user: access.CurrentUser, personal: PersonalDatabases, previous?: string) {
  const items = personal.showAssigned ? await (await import("@/lib/notes")).assignedItems(user, personal) : [];
  return changedList(items, previous);
}

/** Bij focus en elke minuut één verzoek. Houd bij een tijdelijke fout alleen
 * de vorige gegevens van dat onderdeel vast. Een lege lijst is wél een update. */
export async function refreshPersonalNotes(includeAssigned: boolean, previous?: string) {
  const user = await requireUser();
  const showAssigned = z.boolean().parse(includeAssigned);
  const personal = personalDatabases(user);
  const [assigned, shared, reminders] = await Promise.all([
    showAssigned ? personal.then(p => assignedForNotes(user, p, previous)).catch(() => null) : null,
    personal.then(p => sharedWithPreviews(user, p)).catch(() => null),
    import("@/lib/reminders").then(m => m.remindersFor(user.id)).catch(() => null),
  ]);
  return { assigned, shared, reminders };
}

export async function favorite(form: FormData) {
  const user = await requireUser();
  const pageId = id.parse(str(form, "pageId"));
  await access.toggleFavorite(user, pageId);
  revalidatePath("/", "layout");
}

// --- Paginamenu in de zijbalk (zonder door te sturen: je blijft waar je was) ---------------------

export async function getPageMenuInfo(pageId: string) {
  const user = await requireUser();
  return access.pageMenuInfo(user, id.parse(pageId));
}

export type MenuResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Fouten als tekst teruggeven: in productie verbergt Next de tekst van gegooide fouten. */
async function menuAction<T extends object>(run: () => Promise<T>): Promise<MenuResult<T>> {
  try {
    const out = await run();
    revalidatePath("/", "layout");
    return { ok: true, ...out };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false, error: e.message };
    console.error("Actie uit het paginamenu mislukt:", e);
    return { ok: false, error: "Dat is niet gelukt. Probeer het zo nog eens." };
  }
}

export async function duplicatePageAction(pageId: string, opts: { rows?: boolean; automations?: boolean; permissions?: boolean } = {}) {
  const user = await requireUser();
  return menuAction(async () => {
    const { duplicatePage } = await import("@/lib/duplicate");
    const copy = await duplicatePage(user, id.parse(pageId), {
      rows: opts.rows !== false,
      automations: opts.automations !== false,
      permissions: opts.permissions === true,
    });
    revalidatePath("/borden");
    return { id: copy.id, title: copy.title, parentId: copy.parentId, inPrivateSpace: copy.inPrivateSpace, automations: copy.automations };
  });
}

export async function setFavoriteAction(pageId: string, on: boolean) {
  const user = await requireUser();
  return menuAction(async () => {
    const info = await access.pageMenuInfo(user, id.parse(pageId));
    if (info.isFavorite !== Boolean(on)) await access.toggleFavorite(user, pageId);
    return {};
  });
}

/** Een team bovenaan je eigen zijbalk vastzetten (zijbalk per team). */
export async function zetTeamVastAction(spaceId: string, vast: boolean) {
  const user = await requireUser();
  return menuAction(async () => {
    await (await import("@/lib/zijbalk-gebruik")).zetTeamVast(user, id.parse(spaceId), Boolean(vast));
    return {};
  });
}

export async function renamePageAction(pageId: string, title: string) {
  const user = await requireUser();
  return menuAction(async () => (await access.renamePage(user, id.parse(pageId), z.string().max(300).parse(title)), {}));
}

/** Naar de prullenbak. Geeft de bovenliggende pagina mee, zodat het scherm daarheen kan als je op de pagina zelf was. */
export async function trashPageAction(pageId: string) {
  const user = await requireUser();
  return menuAction(async () => {
    const pid = id.parse(pageId);
    const { page } = await access.getPageAccess(user, pid);
    await access.trashPage(user, pid);
    return { parentId: page.parentId };
  });
}

/**
 * Uit de prullenbak terugzetten zonder door te sturen (Ongedaan maken na "naar de prullenbak", en de knop Terugzetten).
 * Met de controle van access.restorePage; via de API is dit restore_page.
 */
export async function restorePageAction(pageId: string) {
  const user = await requireUser();
  return menuAction(async () => (await access.restorePage(user, id.parse(pageId)), {}));
}

/**
 * Doel is "space:<id>" (wortel van een ruimte) of "page:<id>" (onder een pagina). Geeft de oude plek terug (`from`,
 * in dezelfde vorm), zodat Ongedaan maken de pagina daar weer kan neerzetten.
 */
export async function movePageAction(pageId: string, target: string) {
  const user = await requireUser();
  return menuAction(async () => {
    const pid = id.parse(pageId);
    const [kind, targetId] = z.string().max(60).parse(target).split(":");
    const before = await access.getPageAccess(user, pid);
    await access.movePage(user, pid, kind === "page" ? { parentId: id.parse(targetId) } : { spaceId: id.parse(targetId) });
    return { from: before.page.parentId ? `page:${before.page.parentId}` : `space:${before.space.id}` };
  });
}

export async function share(form: FormData) {
  const user = await requireUser();
  const pageId = id.parse(str(form, "pageId"));
  await access.sharePage(user, pageId, id.parse(str(form, "userId")), grantLevel.parse(str(form, "level")));
  revalidatePath(`/p/${pageId}`);
}

export async function unshare(form: FormData) {
  const user = await requireUser();
  const pageId = id.parse(str(form, "pageId"));
  await access.unsharePage(user, pageId, id.parse(str(form, "userId")));
  revalidatePath(`/p/${pageId}`);
}

/** Delen vanuit een scherm dat zelf geen pagina is (Notities & taken): geeft steeds de nieuwe stand terug. */
export async function pageSharingAction(pageId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ sharing: await access.pageSharing(user, id.parse(pageId)) }));
}

export async function sharePageAction(pageId: string, userId: string, level: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const page = id.parse(pageId);
    await access.sharePage(user, page, id.parse(userId), grantLevel.parse(level));
    revalidatePath(`/p/${page}`);
    return { sharing: await access.pageSharing(user, page), plek: await gedeeldePlek(user, id.parse(userId), page) };
  });
}

/** Waar je collega het gedeelde nu vindt (src/lib/gedeeld.ts). Nooit een reden om het delen zelf te laten mislukken. */
async function gedeeldePlek(user: access.CurrentUser, userId: string, pageId?: string) {
  const { plekVoorCollega } = await import("@/lib/gedeeld");
  return plekVoorCollega(user, userId, pageId).catch(() => t("teller.gedeeldMetMij"));
}

/** Delen met een team (V2): alle leden, ook wie er later bij komt. */
export async function shareTeamAction(pageId: string, spaceId: string, level: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const page = id.parse(pageId);
    await access.sharePageWithTeam(user, page, id.parse(spaceId), grantLevel.parse(level));
    revalidatePath(`/p/${page}`);
    return { sharing: await access.pageSharing(user, page) };
  });
}

export async function unshareTeamAction(pageId: string, spaceId: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const page = id.parse(pageId);
    await access.unsharePageWithTeam(user, page, id.parse(spaceId));
    revalidatePath(`/p/${page}`);
    return { sharing: await access.pageSharing(user, page) };
  });
}

export async function unsharePageAction(pageId: string, userId: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const page = id.parse(pageId);
    await access.unsharePage(user, page, id.parse(userId));
    revalidatePath(`/p/${page}`);
    return { sharing: await access.pageSharing(user, page) };
  });
}

// --- Hele notitielijsten delen (Labs-flag lijsten-delen) -----------------------------------------

const lijstId = z.string().min(1).max(40);
const lijstKey = z.string().min(1).max(100);
const ontvanger = z.union([z.object({ userId: z.uuid() }), z.object({ spaceId: z.uuid() })]);

export async function lijstDelingAction(optionId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ sharing: await (await import("@/lib/lijst-delen")).lijstDeling(user, lijstId.parse(optionId)) }));
}

/** Een lijst delen met een collega of team, of het niveau aanpassen; geeft de nieuwe stand terug. */
export async function deelLijstAction(optionId: string, met: { userId: string } | { spaceId: string }, level: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const lib = await import("@/lib/lijst-delen");
    const lijst = lijstId.parse(optionId);
    const wie = ontvanger.parse(met);
    await lib.deelLijst(user, lijst, wie, grantLevel.parse(level));
    return { sharing: await lib.lijstDeling(user, lijst), ...("userId" in wie ? { plek: await gedeeldePlek(user, wie.userId) } : {}) };
  });
}

export async function stopLijstDelenAction(optionId: string, met: { userId: string } | { spaceId: string }) {
  const user = await requireUser();
  return commentAction(async () => {
    const lib = await import("@/lib/lijst-delen");
    const lijst = lijstId.parse(optionId);
    await lib.stopLijstDelen(user, lijst, ontvanger.parse(met));
    return { sharing: await lib.lijstDeling(user, lijst) };
  });
}

/** Een notitie in de lijst van een collega zetten; met een vast sjabloon komen de koppen er meteen in. */
export async function voegToeAanLijstAction(key: string, title: string, template?: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const { isNotitieSjabloon, notitieUitSjabloon } = await import("@/lib/notities-model");
    const { sjabloonTitel } = await import("@/lib/notes");
    const sjabloon = template && isNotitieSjabloon(template) ? template : null;
    const row = await (await import("@/lib/lijst-delen")).voegToeAanLijst(user, lijstKey.parse(key), {
      title: z.string().max(300).parse(title) || (sjabloon ? sjabloonTitel(sjabloon) : ""),
      markdown: sjabloon ? notitieUitSjabloon(sjabloon, "").markdown : undefined,
    });
    return { id: row.id };
  });
}

// --- Databases (R30–R34) ---------------------------------------------------------------------

const dbTemplate = z.enum(DB_TEMPLATES);
const pageTemplate = z.enum(PAGE_TEMPLATES);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Nieuwe database als subpagina of in de wortel van een ruimte; opent hem daarna. */
export async function newDatabase(form: FormData) {
  const user = await requireUser();
  const parentId = form.get("parentId") ? id.parse(str(form, "parentId")) : null;
  const spaceId = form.get("spaceId") ? id.parse(str(form, "spaceId")) : undefined;
  const template = dbTemplate.parse(str(form, "template") || "leeg");
  const { DB_TEMPLATE_LABELS } = await import("@/lib/db-templates");
  const page = await dbs.createDatabase(user, { parentId, spaceId }, { template, title: template === "leeg" ? "" : template === "bord" ? "Bord" : DB_TEMPLATE_LABELS[template] });
  revalidatePath("/", "layout");
  redirect(`/p/${page.id}`);
}

/** Nieuw bord vanaf het scherm Borden: in de wortel van een ruimte, met de bordindeling; opent het daarna. */
export async function newBoardAction(form: FormData) {
  const user = await requireUser();
  const spaceId = id.parse(str(form, "spaceId"));
  const template = str(form, "template");
  // Galerij (plan 4.9): een leeg bord, of een sjabloon als los bord of als hele omgeving (pagina met borden).
  if (template) {
    const { HUB_TEMPLATES } = await import("@/lib/hub-templates");
    const { createHub } = await import("@/lib/hubs");
    const which = z.enum(HUB_TEMPLATES).parse(template);
    const title = z.string().trim().max(200).parse(str(form, "title"));
    const r = await createHub(user, { template: which, spaceId, title: title || undefined, only: str(form, "scope") === "hub" ? undefined : "board" });
    revalidatePath("/", "layout");
    redirect(`/p/${r.id}`);
  }
  const title = z.string().trim().min(1).max(200).parse(str(form, "title"));
  const page = await dbs.createDatabase(user, { parentId: null, spaceId }, { template: "bord", title });
  revalidatePath("/", "layout");
  redirect(`/p/${page.id}`);
}

/** Dashboards (1.59): een nieuw dashboard dat borden verbindt, of een pagina als dashboard bij Borden zetten. */
export async function newDashboardAction(form: FormData) {
  const user = await requireUser();
  const spaceId = id.parse(str(form, "spaceId"));
  const title = z.string().trim().max(200).parse(str(form, "title"));
  const boardIds = z.array(id).min(1).max(10).parse(form.getAll("boards"));
  const { createDashboard } = await import("@/lib/dashboards");
  const r = await createDashboard(user, { spaceId, title, boardIds });
  revalidatePath("/", "layout");
  redirect(`/p/${r.id}`);
}

export async function setDashboardAction(pageId: string, on: boolean) {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/dashboards")).setDashboard(user, id.parse(pageId), on));
  revalidatePath("/", "layout");
  return r;
}

/** R40: eigenaar en archiveren van een bord. */
const boardOwnerLib = () => import("@/lib/board-owner");

export async function boardOwnerCandidatesAction(boardId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ people: await (await boardOwnerLib()).ownerCandidates(user, id.parse(boardId)) }));
}

export async function setBoardOwnerAction(boardId: string, ownerId: string) {
  const user = await requireUser();
  const r = await commentAction(async () => {
    await (await boardOwnerLib()).setBoardOwner(user, id.parse(boardId), id.parse(ownerId));
    return { info: await (await boardOwnerLib()).boardOwnerInfo(user, boardId) };
  });
  revalidatePath("/borden");
  return r;
}

/** R32: bord niet beschikbaar via API en MCP (of weer wel). */
export async function setBoardApiBlockedAction(boardId: string, blocked: boolean) {
  const user = await requireUser();
  return commentAction(async () => {
    await (await import("@/lib/api-access")).setBoardApiBlocked(user, id.parse(boardId), blocked);
    return { info: await (await boardOwnerLib()).boardOwnerInfo(user, boardId) };
  });
}

/** R32: ruimte niet beschikbaar via API en MCP (of weer wel). */
export async function setSpaceApiBlockedAction(spaceId: string, blocked: boolean) {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/api-access")).setSpaceApiBlocked(user, id.parse(spaceId), blocked));
  revalidatePath("/", "layout");
  return r;
}

export async function setBoardArchivedAction(boardId: string, archived: boolean) {
  const user = await requireUser();
  const r = await commentAction(async () => {
    await (await boardOwnerLib()).setBoardArchived(user, id.parse(boardId), archived);
    return { info: await (await boardOwnerLib()).boardOwnerInfo(user, boardId) };
  });
  revalidatePath("/borden");
  revalidatePath("/mijn-werk");
  return r;
}

/** Overstapchecklist (fase 7): ophalen, starten, een punt afvinken, sluiten of weer openen. */
const checklistLib = () => import("@/lib/board-checklist");

export async function boardChecklistAction(boardId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ checklist: await (await checklistLib()).getBoardChecklist(user, id.parse(boardId)) }));
}

export async function startBoardChecklistAction(boardId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ checklist: await (await checklistLib()).startBoardChecklist(user, id.parse(boardId)) }));
}

export async function setBoardChecklistItemAction(boardId: string, item: string, done: boolean) {
  const user = await requireUser();
  return commentAction(async () => {
    const { CHECKLIST_ITEM_IDS } = await import("@/lib/board-checklist-model");
    const itemId = z.enum(CHECKLIST_ITEM_IDS).parse(item);
    return { checklist: await (await checklistLib()).setChecklistItem(user, id.parse(boardId), itemId, Boolean(done)) };
  });
}

export async function closeBoardChecklistAction(boardId: string, closed: boolean) {
  const user = await requireUser();
  return commentAction(async () => ({ checklist: await (await checklistLib()).closeBoardChecklist(user, id.parse(boardId), Boolean(closed)) }));
}

/** 4.5: een bord volgen in drie standen. */
export async function setBoardFollowAction(boardId: string, level: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const lib = await import("@/lib/follows");
    const parsed = z.enum(lib.BOARD_FOLLOW_LEVELS).parse(level);
    return lib.setBoardFollow(user, id.parse(boardId), parsed);
  });
}

export async function keepBoardAction(boardId: string) {
  const user = await requireUser();
  return commentAction(async () => {
    await (await boardOwnerLib()).keepBoard(user, id.parse(boardId));
    return { info: await (await boardOwnerLib()).boardOwnerInfo(user, boardId) };
  });
}

/** Database midden op een pagina (R12): maakt hem als subpagina en geeft het id terug voor het blok in de editor. */
export async function newInlineDatabase(parentId: string, template: string) {
  const user = await requireUser();
  const t = dbTemplate.parse(template);
  const { DB_TEMPLATE_LABELS } = await import("@/lib/db-templates");
  const page = await dbs.createDatabase(user, { parentId: id.parse(parentId) }, { template: t, title: t === "leeg" || t === "bord" ? "Bord" : DB_TEMPLATE_LABELS[t] });
  revalidatePath("/", "layout");
  return page.id;
}

/** "/" → Notities: een notitieblok met je eigen notities. */
export async function newNotesBlock() {
  const user = await requireUser();
  return (await import("@/lib/notes")).notesBlockFor(user);
}

const loadOptions = z.object({ lazyArchive: z.boolean().optional(), loadedGroups: z.array(z.string().max(40)).max(200).optional(), omitSelfRelated: z.boolean().optional() }).optional();

/** Zonder opties: alle rijen (export, tabellen). Borden geven `lazyArchive` mee (R5, 1.64). */
export async function getDatabaseData(databaseId: string, opts?: dbs.LoadOptions) {
  const user = await requireUser();
  return packBoard(await dbs.getDatabase(user, id.parse(databaseId), loadOptions.parse(opts) ?? {}));
}

export async function getDatabaseSchema(databaseId: string) {
  return (await dbs.getDatabaseInfo(await requireUser(), id.parse(databaseId))).schema;
}

const blockIds = z.array(z.string()).max(MAX_DASHBOARD_BOARDS).transform(ids => ids.filter(key => id.safeParse(key).success));

/** Onafhankelijke bronnen. Een verouderde verwijzing mag de andere blokken niet breken. */
export async function getBlockDatabasesAction(databaseIds: string[]) {
  const user = await requireUser();
  const ids = blockIds.parse(databaseIds);
  return (await dbs.getBlockDatabases(user, ids, "computed")).map(packBoard);
}

/** Eén antwoord voor een ingesloten bord, inclusief de persoonlijke tabel en zonder dubbele rijen. */
export async function getEmbeddedDatabase(databaseId: string) {
  const { data, table } = await dbs.getDatabaseForView(await requireUser(), id.parse(databaseId));
  if (!data.schema.board) return { kind: "database" as const, data: packBoard(data) };
  return { kind: "board" as const, data: packBoard(data), table };
}

/** Alleen wat er sinds `since` veranderde (R5). */
export async function getDatabaseChangesAction(databaseId: string, since: string, opts?: dbs.LoadOptions, compact = false) {
  const user = await requireUser();
  const changes = await dbs.getDatabaseChanges(user, id.parse(databaseId), z.string().min(1).max(100).parse(since), loadOptions.parse(opts) ?? {});
  // Een tabblad van vóór de uitrol verwacht ook bij grote updates een lijst.
  return compact === true ? { ...changes, rows: packRows(changes.rows) } : changes;
}

/** De items van een archiefgroep die je openklapt (R5). */
export async function getGroupRowsAction(databaseId: string, groupId: string) {
  const user = await requireUser();
  return dbs.getGroupRows(user, id.parse(databaseId), z.string().min(1).max(40).parse(groupId));
}

/** Geeft een conflict terug in plaats van te gooien: de browser past de wijziging dan toe op de nieuwste versie. */
export async function saveDatabaseSchema(databaseId: string, schema: unknown, base?: unknown) {
  const user = await requireUser();
  try {
    return { ok: true as const, schema: await dbs.saveSchema(user, id.parse(databaseId), schema, base) };
  } catch (e) {
    if (e instanceof dbs.SchemaConflictError) return { ok: false as const, conflict: true, error: e.message };
    if (e instanceof access.AccessError) return { ok: false as const, conflict: false, error: e.message };
    throw e;
  }
}

export async function addDatabaseOption(databaseId: string, propertyId: string, option: unknown) {
  const user = await requireUser();
  return dbs.addOption(user, id.parse(databaseId), z.string().max(50).parse(propertyId), option);
}

const rowInput = z.object({ title: z.string().max(300).optional(), props: z.record(z.string(), z.unknown()).optional() });

/**
 * Besluit 13: een optioneel batch-id uit de browser. Meer aanroepen met hetzelfde id (een bulkactie, plakken, een
 * item met subitems) komen in het activiteitenlog als één bulkactie, die ook na herladen in één stap terug kan.
 */
const batchInput = id.nullish();
const inBatch = async <T,>(user: { id: string }, batchId: unknown, fn: () => Promise<T>) =>
  (await import("@/lib/activity-batch")).inClientBatch(user, batchInput.parse(batchId), fn);

export async function addDatabaseRow(databaseId: string, input: unknown, batchId?: string | null) {
  const user = await requireUser();
  const dbId = id.parse(databaseId);
  const i = rowInput.parse(input);
  return inBatch(user, batchId, async () => {
    // Heeft de database een standaardsjabloon, dan begint een nieuwe rij daarmee. Wat je zelf al
    // invulde (naam, groep, waarden uit een filter) gaat voor.
    if (await dbs.hasDefaultTemplate(user, dbId)) return (await rowTemplates()).createFromTemplate(user, dbId, undefined, i.props ?? {}, i.title);
    return dbs.createRow(user, dbId, i);
  });
}

export async function updateDatabaseRow(rowId: string, patch: unknown, batchId?: string | null) {
  const user = await requireUser();
  const rid = id.parse(rowId);
  const p = rowInput.parse(patch);
  await inBatch(user, batchId, () => dbs.updateRow(user, rid, p));
}

export async function deleteDatabaseRow(rowId: string, batchId?: string | null) {
  const user = await requireUser();
  const rid = id.parse(rowId);
  await inBatch(user, batchId, () => dbs.deleteRow(user, rid));
}

export async function moveDatabaseRow(rowId: string, beforeRowId: string | null) {
  const user = await requireUser();
  await dbs.moveRow(user, id.parse(rowId), beforeRowId ? id.parse(beforeRowId) : null);
}

// --- Borden: rechten per kolom en groep -------------------------------------------------------

/** Zoals menuAction, maar zonder de hele werkplek opnieuw te laden: het bord laadt zichzelf. */
async function boardAction<T extends object>(run: () => Promise<T>): Promise<MenuResult<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "Deze invoer klopt niet." };
    console.error("Bordactie mislukt:", e);
    return { ok: false, error: "Dat is niet gelukt. Probeer het zo nog eens." };
  }
}

export async function getBoardRulesAction(boardId: string) {
  const user = await requireUser();
  return boardAction(async () => (await import("@/lib/boards")).getBoardRules(user, id.parse(boardId)));
}

export async function setBoardRuleAction(boardId: string, rule: unknown) {
  const user = await requireUser();
  return boardAction(async () => ({ rule: await (await import("@/lib/boards")).setBoardRule(user, id.parse(boardId), rule) }));
}

// --- Borden: automatiseringen ----------------------------------------------------------------

const automations = () => import("@/lib/automations");

export async function listAutomationsAction(boardId: string) {
  const user = await requireUser();
  return boardAction(async () => (await automations()).listAutomations(user, id.parse(boardId)));
}

export async function saveAutomationAction(boardId: string, automation: unknown, automationId?: string) {
  const user = await requireUser();
  return boardAction(async () => (await automations()).saveAutomation(user, id.parse(boardId), automation, automationId ? id.parse(automationId) : undefined));
}

export async function setAutomationEnabledAction(automationId: string, enabled: boolean) {
  const user = await requireUser();
  return boardAction(async () => ((await (await automations()).setAutomationEnabled(user, id.parse(automationId), Boolean(enabled))), {}));
}

export async function deleteAutomationAction(automationId: string) {
  const user = await requireUser();
  return boardAction(async () => (await automations()).deleteAutomation(user, id.parse(automationId)));
}

export async function automationLogAction(automationId: string) {
  const user = await requireUser();
  return boardAction(async () => ({ runs: await (await automations()).automationLog(user, id.parse(automationId)) }));
}

export async function runAutomationNowAction(automationId: string) {
  const user = await requireUser();
  return boardAction(async () => (await automations()).runAutomationNow(user, id.parse(automationId)));
}

export async function runButtonAction(automationId: string, rowId: string) {
  const user = await requireUser();
  return boardAction(async () => (await automations()).runButton(user, id.parse(automationId), id.parse(rowId)));
}

export async function addRecipeAction(boardId: string, recipeId: string) {
  const user = await requireUser();
  return boardAction(async () => (await automations()).addRecipe(user, id.parse(boardId), z.string().max(60).parse(recipeId)));
}

export async function automationTargetBoards() {
  const user = await requireUser();
  const targets = await dbs.relationTargets(user);
  return targets;
}

// --- Reacties en updates ---------------------------------------------------------------------

const commentsLib = () => import("@/lib/comments");

async function commentAction<T extends object>(run: () => Promise<T>): Promise<MenuResult<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (e) {
    if (e instanceof access.AccessError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Deze invoer klopt niet." };
    console.error("Reactie mislukt:", e);
    return { ok: false, error: "Dat is niet gelukt. Probeer het zo nog eens." };
  }
}

/** De updates van een pagina of item, zoals het scherm ze toont: dat telt als gezien (4.5). */
export async function listCommentsAction(pageId: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const lib = await commentsLib();
    const list = await lib.listComments(user, id.parse(pageId));
    const readNotifications = list.threads.length ? await lib.markUpdatesSeen(user, pageId) : 0;
    return { ...list, readNotifications };
  });
}

/** Alleen voor bij het openen meegeleverde gesprekken, nadat ze in beeld zijn gekomen. Geeft het aantal nu gelezen meldingen. */
export async function markUpdatesSeenAction(pageId: string) {
  const user = await requireUser();
  return (await commentsLib()).markUpdatesSeen(user, id.parse(pageId));
}

/** Een pagina is geopend (los, niet in het itempaneel): toewijzing en deelmelding erover zijn gelezen (besluit 1). */
export async function markPageOpenedAction(pageId: string) {
  const user = await requireUser();
  const pid = id.parse(pageId);
  const { space } = await access.getPageAccess(user, pid);
  if (space.kind === "private" && space.ownerId === user.id) await (await import("@/lib/nieuw-account")).paginaGeopend(user.id, pid);
  return (await import("@/lib/notifications")).markReadOnPage(user, pid, "opened");
}

export async function toggleLikeAction(commentId: string) {
  const user = await requireUser();
  return commentAction(async () => (await commentsLib()).toggleLike(user, id.parse(commentId)));
}

export async function recordDecisionAction(input: { commentId: string; reason: string; replacesId?: string }) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/decisions")).recordDecision(user, input));
}

export async function pinCommentAction(commentId: string, pinned: boolean) {
  const user = await requireUser();
  return commentAction(async () => ((await (await commentsLib()).setPinned(user, id.parse(commentId), Boolean(pinned))), {}));
}

export async function noteChoicesAction(query: string) {
  const user = await requireUser();
  const { listNotes, notesDatabaseFor } = await import("@/lib/notes");
  const databaseId = await notesDatabaseFor(user, null, { create: false }).catch(() => null);
  if (!databaseId) return [];
  const { notes } = await listNotes(user, { databaseId, query: z.string().max(200).parse(query), limit: 500 });
  return notes.filter(n => n.type === "note" && !n.sharedBy).slice(0, 30).map(({ id, title }) => ({ id, title }));
}

export async function previewNoteAction(noteId: string) {
  const user = await requireUser();
  return commentAction(async () => (await commentsLib()).previewNoteUpdate(user, id.parse(noteId)));
}

export async function addCommentAction(pageId: string, input: unknown) {
  const user = await requireUser();
  return commentAction(async () => {
    const lib = await commentsLib();
    const saved = await lib.addComment(user, id.parse(pageId), lib.commentInput.parse(input), { defer: after });
    // Wie antwoordt, heeft de updates gezien: "gezien door" en de meldingen erover gelezen (besluit 1). Alleen hier in
    // de app; add_comment via de API laat "gelezen" met rust.
    const readNotifications = await lib.markUpdatesSeen(user, pageId).catch(() => 0);
    // Eén antwoord voor plaatsen én weergeven. Een mislukte verversing mag de update niet verdubbelen.
    const list = await lib.listComments(user, pageId).catch(() => null);
    return { ...saved, list, readNotifications };
  });
}

export async function editCommentAction(commentId: string, input: unknown) {
  const user = await requireUser();
  return commentAction(async () => {
    const lib = await commentsLib();
    await lib.editComment(user, id.parse(commentId), lib.editCommentInput.parse(input));
    return {};
  });
}

export async function deleteCommentAction(commentId: string) {
  const user = await requireUser();
  return commentAction(async () => (await commentsLib()).deleteComment(user, id.parse(commentId)));
}

/** Ongedaan maken na verwijderen: terugzetten wat er op de herstelbon staat (src/lib/herstel.ts). */
export async function herstelAction(bon: string) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/herstel")).zetTerug(user, z.string().min(1).max(14_000_000).parse(bon)));
}

export async function resolveCommentAction(commentId: string, resolved: boolean) {
  const user = await requireUser();
  return commentAction(async () => ((await (await commentsLib()).setResolved(user, id.parse(commentId), Boolean(resolved))), {}));
}

// --- Paginageschiedenis ----------------------------------------------------------------------

export async function listVersionsAction(pageId: string) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/versions")).listVersions(user, id.parse(pageId)));
}

export async function versionContentAction(versionId: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const { html, title, editedAt } = await (await import("@/lib/versions")).versionContent(user, id.parse(versionId));
    return { html, title, editedAt };
  });
}

export async function restoreVersionAction(versionId: string) {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/versions")).restoreVersion(user, id.parse(versionId)));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

// --- Sjablonen voor rijen ---------------------------------------------------------------------

const rowTemplates = () => import("@/lib/row-templates");

export async function saveRowAsTemplateAction(rowId: string, name: string) {
  const user = await requireUser();
  return commentAction(async () => (await rowTemplates()).saveRowAsTemplate(user, id.parse(rowId), z.string().max(100).parse(name)));
}

export async function updateTemplateAction(databaseId: string, templateId: string, patch: unknown) {
  const user = await requireUser();
  const p = z.object({ name: z.string().max(100).optional(), title: z.string().max(300).optional(), isDefault: z.boolean().optional() }).parse(patch);
  return commentAction(async () => (await rowTemplates()).updateTemplate(user, id.parse(databaseId), z.string().min(1).max(40).parse(templateId), p));
}

export async function deleteTemplateAction(databaseId: string, templateId: string) {
  const user = await requireUser();
  return commentAction(async () => (await rowTemplates()).deleteTemplate(user, id.parse(databaseId), z.string().min(1).max(40).parse(templateId)));
}

export async function createFromTemplateAction(databaseId: string, templateId: string, extra: unknown) {
  const user = await requireUser();
  return commentAction(async () => {
    const row = await (await rowTemplates()).createFromTemplate(user, id.parse(databaseId), z.string().min(1).max(40).parse(templateId), z.record(z.string().max(40), z.unknown()).parse(extra ?? {}));
    return { id: row.id };
  });
}

/** R41: wat er van een veld afhangt, vóór je het verwijdert. */
export async function propertyUsageAction(databaseId: string, propertyId: string) {
  const user = await requireUser();
  return (await import("@/lib/property-usage")).propertyUsage(user, id.parse(databaseId), z.string().min(1).max(40).parse(propertyId));
}

/** Koppelingen (#37): wat bij deze notitie, taak of pagina hoort, in beide richtingen. */
export async function getPageLinksAction(pageId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ links: await (await import("@/lib/page-links")).getPageLinks(user, id.parse(pageId)) }));
}

export async function linkPagesAction(pageId: string, targetId: string) {
  const user = await requireUser();
  return commentAction(() => import("@/lib/page-links").then((m) => m.linkPages(user, id.parse(pageId), id.parse(targetId))));
}

export async function unlinkPagesAction(pageId: string, targetId: string) {
  const user = await requireUser();
  return commentAction(() => import("@/lib/page-links").then((m) => m.unlinkPages(user, id.parse(pageId), id.parse(targetId))));
}

// --- Urenregistratie --------------------------------------------------------------------------

const timeLib = () => import("@/lib/time-tracking");

export async function startTimerAction(rowId: string) {
  const user = await requireUser();
  return commentAction(async () => (await timeLib()).startTimer(user, id.parse(rowId)));
}

export async function stopTimerAction(rowId?: string) {
  const user = await requireUser();
  return commentAction(async () => (await timeLib()).stopTimer(user, rowId ? id.parse(rowId) : undefined));
}

export async function logTimeAction(rowId: string, minutes: number, day: string, note?: string) {
  const user = await requireUser();
  return commentAction(async () => (await timeLib()).logTime(user, id.parse(rowId), { minutes: z.number().parse(minutes), day: z.string().max(10).parse(day), note: note ? z.string().max(300).parse(note) : null }));
}

export async function deleteTimeEntryAction(entryId: string) {
  const user = await requireUser();
  const r = await commentAction(async () => (await timeLib()).deleteEntry(user, id.parse(entryId)));
  revalidatePath("/uren");
  return r;
}

// --- Startchecklist (beheer) -----------------------------------------------------------------

export async function saveOnboardingAction(form: FormData) {
  const user = await requireUser();
  const { setOnboarding } = await import("@/lib/onboarding");
  await setOnboarding(user, {
    enabled: form.get("enabled") === "on",
    title: str(form, "title"),
    intro: str(form, "intro"),
    items: str(form, "items").split("\n").map((l) => l.trim()).filter(Boolean),
  });
  revalidatePath("/instellingen/beheer");
}

// --- Nieuwe collega: team kiezen, startpakket en rondleiding (batch 6) --------------------------

/** "Bij welk team hoor je?": altijd voor jezelf (wie je bent, komt uit de sessie). */
export async function vraagTeamAction(teamId: string) {
  const user = await requireUser();
  const r = await commentAction(async () => ({ verzoek: await (await import("@/lib/team-verzoek")).vraagTeam(user, id.parse(teamId)) }));
  revalidatePath("/mijn-werk");
  return r;
}

export async function trekVerzoekInAction() {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/team-verzoek")).trekVerzoekIn(user));
  revalidatePath("/mijn-werk");
  return r;
}

export async function behandelVerzoekAction(verzoekId: string, akkoord: boolean, toch = false) {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/team-verzoek")).behandelVerzoek(user, id.parse(verzoekId), z.boolean().parse(akkoord), { toch: z.boolean().parse(toch) }));
  if (r.ok && !r.al) revalidatePath("/", "layout");
  return r;
}

export async function saveStartpakketAction(_prev: { message?: string; error?: string } | null, form: FormData) {
  const user = await requireUser();
  const { pakketUitTekst } = await import("@/lib/startpakket-model");
  const r = await commentAction(async () =>
    (await import("@/lib/startpakket")).zetStartpakket(user, id.parse(str(form, "teamId")), pakketUitTekst({
      aan: form.get("aan") === "on", lijsten: str(form, "lijsten"), stappen: str(form, "stappen"), welkomTitel: str(form, "welkomTitel"), welkomTekst: str(form, "welkomTekst"),
    })),
  );
  if (!r.ok) return { error: r.error };
  revalidatePath("/", "layout");
  return { message: (await import("@/lib/teksten")).t("startpakket.opgeslagen", { team: r.team }) };
}

export async function rondleidingStapAction(stap: string) {
  const user = await requireUser();
  const { rondleidingStap, RONDLEIDING_STAPPEN } = await import("@/lib/nieuw-account");
  await rondleidingStap(user, z.enum(RONDLEIDING_STAPPEN).parse(stap));
}

export async function rondleidingWegAction(weg: boolean) {
  const user = await requireUser();
  await (await import("@/lib/nieuw-account")).rondleidingWeg(user, z.boolean().parse(weg));
  revalidatePath("/mijn-werk");
}

/** Homebase Labs, beheer: fase en testers van één functie. De beheerderscontrole zit in zetLab. */
export async function saveLabAction(form: FormData) {
  const user = await requireUser();
  const { zetLab } = await import("@/lib/labs");
  await zetLab(user, str(form, "flag"), {
    fase: z.enum(["uit", "testers", "iedereen"]).parse(str(form, "fase")),
    testers: form.getAll("testers").map((v) => id.parse(String(v))),
    ...(form.has("nieuwVeld") ? { nieuw: form.has("nieuw") } : {}),
  });
  revalidatePath("/", "layout");
}

/** Homebase Labs, voor jezelf: "Voor mij uitzetten" of "Weer aanzetten". Raakt alleen je eigen id. */
export async function zelfLabAction(form: FormData) {
  const user = await requireUser();
  const { zelfUitzetten } = await import("@/lib/labs");
  await zelfUitzetten(user, str(form, "flag"), { weerAan: str(form, "aan") === "true" });
  revalidatePath("/", "layout");
}

/** De veegrichting op dit apparaat (besluit 46): alleen een weergavekeuze, dus een cookie. */
export async function veegRichtingAction(form: FormData) {
  await requireUser();
  const [{ cookies }, { VEEG_COOKIE }] = await Promise.all([import("next/headers"), import("@/lib/ui-prefs")]);
  const jar = await cookies();
  if (str(form, "om") === "true") jar.set(VEEG_COOKIE, "om", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: false });
  else jar.delete(VEEG_COOKIE);
  revalidatePath("/instellingen");
}

export async function giveOnboardingAction() {
  const user = await requireUser();
  const n = await (await import("@/lib/onboarding")).giveOnboardingToEveryone(user);
  revalidatePath("/instellingen/beheer");
  return n;
}

// --- Volgen ----------------------------------------------------------------------------------

export async function setFollowAction(pageId: string, on: boolean) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/follows")).setFollow(user, id.parse(pageId), Boolean(on)));
}

// --- Formulieren ------------------------------------------------------------------------------

export async function submitFormAction(databaseId: string, viewId: string, answers: unknown) {
  const user = await requireUser();
  return commentAction(async () => {
    const parsed = z.record(z.string().max(40), z.unknown()).parse(answers);
    return (await import("@/lib/forms")).submitForm(user, id.parse(databaseId), z.string().min(1).max(40).parse(viewId), parsed);
  });
}

// --- Pagina uit sjabloon (R72) ----------------------------------------------------------------

export async function newPageFromTemplate(form: FormData) {
  const user = await requireUser();
  const parentId = form.get("parentId") ? id.parse(str(form, "parentId")) : null;
  const spaceId = form.get("spaceId") ? id.parse(str(form, "spaceId")) : undefined;
  const template = pageTemplate.parse(str(form, "template"));
  const { PAGE_TEMPLATE_TITLES } = await import("@/lib/page-templates");
  const page = await access.createPage(user, { parentId, spaceId, title: PAGE_TEMPLATE_TITLES[template]() });
  await docs.setTemplate(user, page.id, template);
  revalidatePath("/", "layout");
  redirect(`/p/${page.id}`);
}

/** Een sjabloon met borden op de pagina die open staat: de borden eronder, en de blokken voor de editor (Labs: sjablonen). */
export async function hubOpPaginaAction(pageId: string, template: string) {
  const user = await requireUser();
  return commentAction(async () => {
    const { HUB_TEMPLATES } = await import("@/lib/hub-templates");
    const r = await (await import("@/lib/hubs")).hubOnPage(user, id.parse(pageId), z.enum(HUB_TEMPLATES).parse(template));
    revalidatePath("/", "layout");
    return { borden: r.boards.map((b) => b.id), blokken: r.blocks as unknown[] };
  });
}

// --- Eigen pagina's als teamsjabloon (Labs: sjablonen) ----------------------------------------------------------------

const teamSjabloon = () => import("@/lib/team-sjablonen");

export async function teamSjablonenAction() {
  const user = await requireUser();
  return commentAction(async () => ({ sjablonen: await (await teamSjabloon()).teamSjablonen(user) }));
}

/** Wat er al ingevuld kan worden als je een pagina als sjabloon bewaart. */
export async function bewaarVoorstelAction(pageId: string) {
  const user = await requireUser();
  return commentAction(async () => ({ voorstel: await (await teamSjabloon()).bewaarVoorstel(user, id.parse(pageId)) }));
}

export async function bewaarAlsTeamSjabloonAction(pageId: string, input: { spaceId: string; naam: string; kort: string; datum: boolean }) {
  const user = await requireUser();
  return commentAction(async () => {
    const i = z.object({ spaceId: z.string().uuid(), naam: z.string().max(300), kort: z.string().max(300), datum: z.boolean() }).parse(input);
    return (await teamSjabloon()).bewaarAlsTeamSjabloon(user, id.parse(pageId), i);
  });
}

export async function wijzigTeamSjabloonAction(sjabloonId: string, input: { kort: string; datum: boolean }) {
  const user = await requireUser();
  return commentAction(async () => {
    const i = z.object({ kort: z.string().max(300), datum: z.boolean() }).parse(input);
    const r = await (await teamSjabloon()).wijzigTeamSjabloon(user, id.parse(sjabloonId), i);
    revalidatePath(`/p/${sjabloonId}`);
    return r;
  });
}

export async function haalTeamSjabloonWegAction(sjabloonId: string, terug = false) {
  const user = await requireUser();
  return menuAction(async () => (await teamSjabloon()).haalTeamSjabloonWeg(user, id.parse(sjabloonId), terug === true));
}

export async function teamSjabloonVoorbeeldAction(sjabloonId: string) {
  const user = await requireUser();
  return commentAction(async () => (await teamSjabloon()).teamSjabloonVoorbeeld(user, id.parse(sjabloonId)));
}

/** De blokken voor de pagina die open staat; de editor zet ze er zelf in, als één stap terug. */
export async function teamSjabloonOpPaginaAction(pageId: string, sjabloonId: string) {
  const user = await requireUser();
  return commentAction(async () => (await teamSjabloon()).teamSjabloonOpPagina(user, id.parse(sjabloonId), id.parse(pageId)));
}

// --- Beheer ---------------------------------------------------------------------------------

export async function adminSetActive(form: FormData) {
  const user = await requireUser();
  await admin.setUserActive(user, id.parse(str(form, "userId")), str(form, "active") === "true");
  revalidatePath("/instellingen/beheer");
}

export async function adminCreateTeam(form: FormData) {
  const user = await requireUser();
  await admin.createTeamSpace(user, str(form, "name"));
  revalidatePath("/", "layout");
}

export async function adminSetMember(form: FormData) {
  const user = await requireUser();
  const level = str(form, "level");
  await admin.setTeamMember(
    user,
    id.parse(str(form, "spaceId")),
    id.parse(str(form, "userId")),
    level === "remove" ? null : grantLevel.parse(level),
  );
  revalidatePath("/", "layout");
}

// --- Bekijk als testgebruiker (src/lib/test-users.ts) ---------------------------------------
// Altijd met de echte gebruiker (requireRealUser), ook als je op dat moment als iemand anders kijkt.

export async function createTestUserAction(form: FormData) {
  const real = await requireRealUser();
  const { createTestUser } = await import("@/lib/test-users");
  const teams = form
    .getAll("spaceId")
    .map(String)
    .filter((s) => id.safeParse(s).success)
    .map((spaceId) => ({ spaceId, level: grantLevel.parse(str(form, `level-${spaceId}`) || "edit") }));
  await createTestUser(real, { name: str(form, "name"), isAdmin: form.get("isAdmin") === "on", teams });
  revalidatePath("/instellingen/beheer");
}

export async function startViewAsAction(form: FormData) {
  const real = await requireRealUser();
  const { startViewAs } = await import("@/lib/test-users");
  await startViewAs(real, id.parse(str(form, "userId")));
  revalidatePath("/", "layout");
  redirect("/");
}

export async function stopViewAsAction() {
  const real = await requireRealUser();
  const { stopViewAs } = await import("@/lib/test-users");
  await stopViewAs(real);
  revalidatePath("/", "layout");
  redirect("/instellingen/beheer");
}

/** Notion-import starten. Geeft een fout als tekst terug (in productie verbergt Next gegooide fouten, issue #6). */
export async function startImportAction(_prev: { error?: string; source?: string; target?: string } | null, form: FormData): Promise<{ error?: string; source?: string; target?: string }> {
  const user = await requireUser();
  const { startNotionImport } = await import("@/lib/notion/import");
  // Na een fout de link en de keuze terugzetten (het token bewust niet).
  const keep = { source: str(form, "source").slice(0, 500), target: str(form, "targetSpaceId") };
  let jobId: string;
  try {
    const target = id.safeParse(str(form, "targetSpaceId"));
    if (!target.success) return { error: "Kies waar de import moet komen.", ...keep };
    ({ jobId } = await startNotionImport(user, { token: str(form, "token"), source: str(form, "source"), targetSpaceId: target.data }));
  } catch (e) {
    if (e instanceof access.AccessError) return { error: e.message, ...keep };
    console.error("Notion-import starten mislukt:", e);
    return { error: "De import kon niet starten. Probeer het zo nog eens.", ...keep };
  }
  // De import loopt op de achtergrond door; de pagina toont de voortgang.
  redirect(`/instellingen/importeren?taak=${jobId}`);
}

// ---------------------------------------------------------------------------
// Gedeelde ruimtes (iedereen kan ze maken en zelf leden toevoegen)
// ---------------------------------------------------------------------------

export async function createSharedSpace(form: FormData) {
  const user = await requireUser();
  const space = await sharedSpaces.createSharedSpace(user, str(form, "name"));
  revalidatePath("/", "layout");
  redirect(`/ruimte/${space.id}`);
}

export async function renameSharedSpace(form: FormData) {
  const user = await requireUser();
  const spaceId = id.parse(str(form, "spaceId"));
  await sharedSpaces.renameSharedSpace(user, spaceId, str(form, "name"));
  revalidatePath("/", "layout");
}

export async function saveSharedSpaceIcon(spaceId: string, icon: string | null) {
  const user = await requireUser();
  await sharedSpaces.setSharedSpaceIcon(user, id.parse(spaceId), icon === null ? null : z.string().max(16).parse(icon));
  revalidatePath("/", "layout");
}

export async function trashSharedSpace(form: FormData) {
  const user = await requireUser();
  const spaceId = id.parse(str(form, "spaceId"));
  await sharedSpaces.trashSharedSpace(user, spaceId);
  revalidatePath("/", "layout");
  const back = str(form, "back");
  redirect(back === "/instellingen/beheer" ? "/instellingen/beheer" : "/prullenbak");
}

export async function restoreSharedSpace(form: FormData) {
  const user = await requireUser();
  const spaceId = id.parse(str(form, "spaceId"));
  await sharedSpaces.restoreSharedSpace(user, spaceId);
  revalidatePath("/", "layout");
}

export async function setSharedSpaceMember(form: FormData) {
  const user = await requireUser();
  const spaceId = id.parse(str(form, "spaceId"));
  const level = str(form, "level");
  await sharedSpaces.setSharedSpaceMember(user, spaceId, id.parse(str(form, "userId")), level === "remove" ? null : grantLevel.parse(level));
  revalidatePath("/", "layout");
}

export async function setTeamLeadAction(form: FormData) {
  const user = await requireUser();
  await sharedSpaces.setTeamLead(user, id.parse(str(form, "spaceId")), id.parse(str(form, "userId")), str(form, "lead") === "true");
  revalidatePath("/", "layout");
}

export async function setTeamDeadlineMailAction(_prev: { message?: string; error?: string } | null, form: FormData) {
  const user = await requireUser();
  try {
    await sharedSpaces.setTeamDeadlineMail(user, id.parse(str(form, "spaceId")), { on: form.get("on") === "on", days: Number(str(form, "days")) });
    revalidatePath("/", "layout");
    return { message: "Opgeslagen." };
  } catch (e) {
    if (e instanceof access.AccessError) return { error: e.message };
    throw e;
  }
}

/** "Geen mails meer over dit bord" (R53), of weer wel. */
export async function setBoardMailMutedAction(form: FormData) {
  const user = await requireUser();
  await (await import("@/lib/mail-mutes")).setBoardMailMuted(user, id.parse(str(form, "databaseId")), str(form, "muted") === "true");
  revalidatePath("/instellingen");
  revalidatePath("/mail/stil/[id]", "page");
}

/** R37: Werk overdragen bij vertrek, in één keer (beheer, of een teamlead binnen de eigen ruimte). */
export async function offboardingPreviewAction(fromUserId: string, spaceId?: string) {
  const user = await requireUser();
  return commentAction(async () => ({ preview: await (await import("@/lib/offboarding")).offboardingPreview(user, id.parse(fromUserId), { spaceId: spaceId ? id.parse(spaceId) : undefined }) }));
}

export async function transferAllWorkAction(input: {
  fromUserId: string;
  toUserId: string;
  spaceId?: string;
  items: boolean;
  automations: boolean;
  boards: boolean;
  deactivate?: boolean;
}) {
  const user = await requireUser();
  const r = await commentAction(async () => {
    const lib = await import("@/lib/offboarding");
    const result = await lib.transferAllWork(user, {
      fromUserId: id.parse(input.fromUserId),
      toUserId: id.parse(input.toUserId),
      spaceId: input.spaceId ? id.parse(input.spaceId) : undefined,
      items: input.items,
      automations: input.automations,
      boards: input.boards,
      deactivate: !!input.deactivate,
    });
    const to = await access.getUser(input.toUserId);
    return { result, lines: lib.describeResult(result, to?.name ?? "de opvolger") };
  });
  revalidatePath("/", "layout");
  return r;
}

/** Snelzoeken (Ctrl K): de beste treffers, zonder de zoekpagina te openen. */
export async function quickSearch(query: string) {
  const user = await requireUser();
  const hits = await searchPages(user, z.string().max(200).parse(query), 8, { snippets: false });
  const info = await (await import("@/lib/search")).describeHits(user, hits);
  return hits.map((h) => ({ id: h.id, title: h.title, spaceName: h.boardTitle ?? h.spaceName, type: info[h.id]?.type ?? "page", status: info[h.id]?.status ?? null, href: info[h.id]?.href ?? `/p/${h.id}` }));
}

const notitiePlek = z.object({ lijst: z.string().max(60), label: z.string().max(60), vastgezet: z.boolean() }).partial();

/**
 * Ctrl+K en "+" op de telefoon: een notitie maken met alleen een titel, in Postvak In of op de plek die open staat (een
 * lijst als optie-id, een label op naam). Lukt die plek niet, dan staat de notitie er wel gewoon: `opPlek` is dan false.
 */
export async function quickAddNoteAction(title: string, plek?: z.infer<typeof notitiePlek>) {
  const user = await requireUser();
  const notes = await import("@/lib/notes");
  const waar = notitiePlek.parse(plek ?? {});
  const note = await notes.addNote(user, { title: z.string().trim().min(1).max(300).parse(title) });
  if (!waar.lijst && !waar.label && !waar.vastgezet) return { ...note, opPlek: true };
  const opPlek = await notes.updateNote(user, {
    id: note.id,
    ...(waar.lijst ? { list: waar.lijst } : {}),
    ...(waar.label ? { labels: [waar.label] } : {}),
    ...(waar.vastgezet ? { pinned: true } : {}),
  }).then(() => true, () => false);
  return { ...note, opPlek };
}

/** Wie bij dit bord kan, voor `@naam` in "+ item toevoegen" (bouwsteen F5). Pas opgehaald als je een @ typt. */
export async function boardPeopleAction(boardId: string): Promise<{ id: string; name: string }[]> {
  const user = await requireUser();
  const { boardPeople } = await import("@/lib/access");
  return boardPeople(user, id.parse(boardId));
}

/** Ctrl+K: je borden (niet gearchiveerd), voor "Nieuw item op…". Zonder bewerkrecht weigert het toevoegen zelf. */
/** Voor de bordwissel in de kop van een bord: alle borden waar je bij kunt, per ruimte, met de mappen erboven. */
export async function boardSwitchList() {
  const user = await requireUser();
  const data = await access.getSidebar(user);
  const { boardNavFromSidebar, flattenBoards } = await import("@/lib/board-nav-model");
  return boardNavFromSidebar(data).map((g) => ({ key: g.key, name: g.name, icon: g.icon, boards: flattenBoards(g.nodes) }));
}

export async function boardsForNewItem() {
  const user = await requireUser();
  const { listBoardChoices } = await import("@/lib/board-list");
  const spaces = await listBoardChoices(user);
  return spaces.flatMap((s) =>
    s.boards
      .filter((b) => !b.archivedAt)
      .map((b) => ({ id: b.id, title: b.title || "Naamloos", spaceName: s.name, favorite: b.favorite, updatedAt: b.updatedAt })),
  );
}

// --- API-sleutels (API en MCP) ---------------------------------------------------------------

export async function createApiTokenAction(_prev: { token?: string; error?: string } | null, form: FormData) {
  const user = await requireUser();
  const { createApiToken } = await import("@/lib/api/tokens");
  try {
    const { token } = await createApiToken(user, str(form, "name"));
    revalidatePath("/instellingen/api");
    return { token };
  } catch (e) {
    return { error: e instanceof access.AccessError ? e.message : "Maken is niet gelukt." };
  }
}

export async function revokeApiTokenAction(form: FormData) {
  const user = await requireUser();
  const { revokeApiToken } = await import("@/lib/api/tokens");
  await revokeApiToken(user, id.parse(str(form, "tokenId")));
  revalidatePath("/instellingen/api");
}

export async function getMoveTargets(pageId: string) {
  const user = await requireUser();
  return access.moveTargets(user, id.parse(pageId));
}

// --- Databases: relaties en verwijderde rijen ------------------------------------------------

export async function getRelationTargets() {
  const user = await requireUser();
  return dbs.relationTargets(user);
}

export async function getDeletedRows(databaseId: string) {
  const user = await requireUser();
  return dbs.deletedRows(user, id.parse(databaseId));
}

export async function restoreDatabaseRow(rowId: string, batchId?: string | null) {
  const user = await requireUser();
  const rid = id.parse(rowId);
  await inBatch(user, batchId, () => dbs.restoreRow(user, rid));
}

// --- Meldingen -------------------------------------------------------------------------------

export async function getNotifications() {
  const user = await requireUser();
  const { listNotifications, unreadCount } = await import("@/lib/notifications");
  const [items, unread] = await Promise.all([listNotifications(user, 40), unreadCount(user)]);
  return { items, unread };
}

export async function getUnreadNotificationCount() {
  const user = await requireUser();
  const { unreadCount } = await import("@/lib/notifications");
  return unreadCount(user);
}

/** Geeft terug welke meldingen hierdoor gelezen werden (voor Ongedaan maken van Alles gelezen). */
export async function markNotificationsRead(ids?: string[]): Promise<string[]> {
  const user = await requireUser();
  const { markRead } = await import("@/lib/notifications");
  return markRead(user, ids ? z.array(id).max(100).parse(ids) : undefined);
}

/** De inbox (4.5): een tabblad, eventueel alleen ongelezen, en verder bladeren met before. */
export async function getInboxAction(tab: string, unreadOnly: boolean, before?: string) {
  const user = await requireUser();
  const { INBOX_TABS, listNotifications, unreadPerTab } = await import("@/lib/notifications");
  const query = { tab: z.enum(INBOX_TABS).parse(tab), unreadOnly: Boolean(unreadOnly), before: before ? z.iso.datetime().parse(before) : undefined };
  const [items, counts] = await Promise.all([listNotifications(user, 40, query), unreadPerTab(user)]);
  return { items, counts };
}

export async function setNotificationSavedAction(notificationId: string, saved: boolean) {
  const user = await requireUser();
  return commentAction(async () => {
    await (await import("@/lib/notifications")).setSaved(user, id.parse(notificationId), Boolean(saved));
    return {};
  });
}

export async function markNotificationsUnreadAction(ids: string[]) {
  const user = await requireUser();
  await (await import("@/lib/notifications")).markUnread(user, z.array(id).min(1).max(100).parse(ids));
}

// --- OAuth: toestemming voor een gekoppelde app (Claude-connector) ------------------------------

export async function decideOAuth(form: FormData) {
  const { auth } = await import("@/auth");
  const { checkAuthorize, denyRedirect, issueCode } = await import("@/lib/oauth");
  const session = await auth();
  const user = session?.user?.id ? await access.getUser(session.user.id) : undefined;
  if (!user?.active) redirect("/login");
  const params = Object.fromEntries(new URLSearchParams(str(form, "q")));
  const check = await checkAuthorize(params);
  if (!check.ok) redirect(check.fatal ? "/" : check.redirect);
  const me = { id: user.id, isAdmin: user.isAdmin, active: user.active, name: user.name, email: user.email };
  redirect(str(form, "decision") === "allow" ? await issueCode(me, check.req) : denyRedirect(check.req));
}

export async function revokeOAuthConnection(form: FormData) {
  const user = await requireUser();
  const { revokeConnection } = await import("@/lib/oauth");
  await revokeConnection(user, id.parse(str(form, "connectionId")));
  revalidatePath("/instellingen/api");
}

// --- Feedback (knop in de zijbalk) --------------------------------------------------------------

export type FeedbackResult = { ok: true; number: number; url: string } | { ok: false; error: string };

/** Geeft een fout terug in plaats van te gooien: in productie verbergt Next de tekst van gegooide fouten. */
export async function sendFeedbackAction(input: {
  kind: string;
  title: string;
  description?: string;
  page?: string;
  desktopVersion?: string | null;
  platform?: string | null;
}): Promise<FeedbackResult> {
  const user = await requireUser();
  const { headers } = await import("next/headers");
  const { FeedbackError, sendFeedback } = await import("@/lib/feedback");
  const desktopApp = Boolean(input.desktopVersion);
  try {
    const r = await sendFeedback(
      user,
      { kind: input.kind as "bug", title: String(input.title ?? ""), description: input.description, page: input.page },
      {
        via: desktopApp ? "desktop" : "web",
        userAgent: (await headers()).get("user-agent"),
        desktopVersion: input.desktopVersion,
        platform: input.platform,
      },
    );
    return { ok: true, number: r.number, url: r.url };
  } catch (e) {
    if (e instanceof FeedbackError || e instanceof access.AccessError) return { ok: false, error: e.message };
    console.error("Feedback versturen mislukt:", e);
    return { ok: false, error: "Er ging iets mis bij het versturen. Probeer het zo nog eens." };
  }
}

// ---- Agendafeed (R42) ----

export async function resetCalendarFeedAction() {
  const user = await requireUser();
  await (await import("@/lib/agenda-feed")).resetCalendarFeed(user);
  revalidatePath("/instellingen");
}

export async function removeCalendarFeedAction() {
  const user = await requireUser();
  await (await import("@/lib/agenda-feed")).removeCalendarFeed(user);
  revalidatePath("/instellingen");
}

export async function returnSummaryAction(day?: string) {
  const user = await requireUser();
  return (await import("@/lib/return-summary")).getReturnSummary(user, z.iso.date().optional().parse(day));
}

/** "Bijgelezen": de terugblik weg, en jouw meldingen over de updates die erin stonden gelezen (besluit 1). */
export async function dismissReturnAction(start: string, commentIds: string[] = []) {
  const user = await requireUser();
  const ids = z.array(id).max(1000).parse(commentIds);
  const result = await (await import("@/lib/return-summary")).dismissReturn(user, z.iso.datetime().parse(start));
  const readNotifications = await (await import("@/lib/notifications")).markReadForComments(user, ids);
  revalidatePath("/mijn-werk");
  return { ...result, readNotifications };
}

// ---- Afwezig (R39) ----

export async function saveAwayAction(form: FormData) {
  const user = await requireUser();
  const until = str(form, "awayUntil").trim();
  const standIn = str(form, "standInId").trim();
  await (await import("@/lib/away")).setAway(user, { awayUntil: until || null, standInId: standIn ? id.parse(standIn) : null });
  revalidatePath("/", "layout");
}

export async function clearAwayAction() {
  const user = await requireUser();
  await (await import("@/lib/away")).setAway(user, { awayUntil: null });
  revalidatePath("/", "layout");
}

// ---- Archiveren (R21) ----

export async function archiveRowAction(rowId: string, batchId?: string | null) {
  const user = await requireUser();
  const rid = id.parse(rowId);
  return inBatch(user, batchId, async () => (await import("@/lib/archive")).archiveRow(user, rid));
}

/** 1.60: het archief van een bord (knop Archief in de bordkop) en het overkoepelende archief. */
export async function boardArchiveAction(boardId: string) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/archive-list")).listArchive(user, { boardId: id.parse(boardId) }));
}

/** Het hele archief opnieuw ophalen, na Ongedaan maken op de archiefpagina (F3). */
export async function archiveOverviewAction() {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/archive-list")).listArchive(user));
}

export async function setGroupArchivedAction(boardId: string, groupId: string, archived: boolean) {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/archive")).setGroupArchived(user, id.parse(boardId), z.string().min(1).max(40).parse(groupId), archived));
  revalidatePath("/archief");
  return r;
}

export async function restoreArchivedRowAction(rowId: string, toGroupId: string | null) {
  const user = await requireUser();
  const r = await commentAction(async () => (await import("@/lib/archive")).unarchiveRow(user, id.parse(rowId), toGroupId));
  revalidatePath("/archief");
  return r;
}

export async function unarchiveRowAction(rowId: string, toGroupId: string | null, batchId?: string | null) {
  const user = await requireUser();
  const rid = id.parse(rowId);
  return inBatch(user, batchId, async () => (await import("@/lib/archive")).unarchiveRow(user, rid, toGroupId));
}

// ---- Pushmeldingen (R23) ----

export async function sendTestPushAction(): Promise<number> {
  const user = await requireUser();
  return (await import("@/lib/push")).sendTestPush(user);
}

export async function removePushDeviceAction(form: FormData) {
  const user = await requireUser();
  await (await import("@/lib/push")).unsubscribePush(user, { id: id.parse(str(form, "id")) });
  revalidatePath("/instellingen");
}

// ---- Rondleiding (R4) ----

export async function finishTourAction() {
  const user = await requireUser();
  await (await import("@/lib/settings")).setTourDone(user, true);
}

export async function restartTourAction() {
  const user = await requireUser();
  await (await import("@/lib/settings")).setTourDone(user, false);
  revalidatePath("/", "layout");
  // De rondleiding begint bij Mijn werk, het startpunt.
  redirect("/mijn-werk");
}

// ---- Activiteitenlog (4.6) ----

export async function getActivityAction(by: { rowId?: string; databaseId?: string }, before?: string) {
  const user = await requireUser();
  return commentAction(async () => ({
    entries: await (await import("@/lib/activity")).listActivity(
      user,
      { rowId: by.rowId ? id.parse(by.rowId) : undefined, databaseId: by.databaseId ? id.parse(by.databaseId) : undefined },
      { limit: 50, before: before ? z.iso.datetime().parse(before) : undefined },
    ),
  }));
}

/** Statuswijzigingen van de borden sinds `since`, voor het verloop per week in een grafiek (4.8 punt 2). */
export async function getStatusChangesAction(databaseIds: string[], since: string) {
  const user = await requireUser();
  return (await import("@/lib/activity")).statusChangesForBoards(user, blockIds.parse(databaseIds), z.iso.datetime().parse(since));
}

/** Recente updates op items van deze borden, voor het werkblok Recente updates (4.8 punt 3). */
export async function recentBoardUpdatesAction(boardIds: string[], limit?: number) {
  const user = await requireUser();
  return (await import("@/lib/work")).recentBoardUpdates(user, z.array(id).max(10).parse(boardIds), z.number().int().min(1).max(50).optional().parse(limit));
}

export async function revertActivityAction(activityId: string) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/activity")).revertActivity(user, id.parse(activityId)));
}

/** Een paar losse wijzigingen (kort na elkaar) samen terugzetten, met per veld de conflictregel. */
export async function revertActivitiesAction(ids: string[]) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/activity")).revertActivities(user, z.array(id).min(1).max(200).parse(ids)));
}

/** Wie wijzigde dit veld nadat jij er `left` in zette? Voor de melding na Ctrl+Z; null als dat niet bekend is. */
export async function laterChangeAction(rowId: string, property: string, left: unknown) {
  const user = await requireUser();
  return (await import("@/lib/activity"))
    .laterChange(user, id.parse(rowId), z.string().max(80).parse(property), (left ?? null) as PropValue | null)
    .catch(() => null);
}

/**
 * Besluit 13: een hele bulkactie (alles met dit batch-id) in één keer terugdraaien, ook na herladen. Geeft
 * `{ ok: true, batchId, revertBatchId, restored, skipped, reverted, notReverted }` of `{ ok: false, error }`.
 */
export async function revertActivityBatchAction(batchId: string) {
  const user = await requireUser();
  return commentAction(async () => (await import("@/lib/activity")).revertActivityBatch(user, id.parse(batchId)));
}

/** Planning (fase 2b): sluitingsdagen en de basislijn voor de tijdlijn. */
const scheduleLib = () => import("@/lib/schedule");

export async function closureDaysAction() {
  await requireUser();
  return (await scheduleLib()).closureDays();
}

export async function baselineAction(boardId: string) {
  const user = await requireUser();
  return (await scheduleLib()).getBaseline(user, id.parse(boardId)).catch(() => null);
}

export async function saveBaselineAction(boardId: string, dateProperty: string | null) {
  const user = await requireUser();
  return menuAction(async () => {
    const lib = await scheduleLib();
    const r = await lib.saveBaseline(user, id.parse(boardId), dateProperty);
    return { items: r.items, baseline: await lib.getBaseline(user, boardId) };
  });
}

export async function clearBaselineAction(boardId: string) {
  const user = await requireUser();
  return menuAction(async () => {
    await (await scheduleLib()).clearBaseline(user, id.parse(boardId));
    return {};
  });
}

export async function setClosureDaysAction(days: { date: string; name: string }[]) {
  const user = await requireUser();
  return menuAction(async () => ({ days: await (await scheduleLib()).setClosureDays(user, days) }));
}
