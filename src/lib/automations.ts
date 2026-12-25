import "server-only";
import { archivedRowIds } from "./archive-sql";
import { archivedRowsOf } from "./archive-model";
import { maskTeamsUrl } from "./teams";
import { maskWebhookUrl } from "./webhook-model";
import { AsyncLocalStorage } from "node:async_hooks";
import { and, desc, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { automationFired, automationRuns, boardAutomations, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, loadBoardRules, requirePageLevel, type CurrentUser } from "./access";
import {
  BOARD_ACTIONS,
  PARENT_ACTIONS,
  actionSchema,
  automationInput,
  conditionSchema,
  describeAction,
  describeAutomation,
  describeTrigger,
  eventMatches,
  itemDayFor,
  levelFits,
  onParent,
  localParts,
  recurringDue,
  valueText,
  referencedTargets,
  renderTemplate,
  triggerSchema,
  type Action,
  type Automation,
  type AutomationInput,
  type Condition,
  type ItemEvent,
  type Recipients,
  type TemplateContext,
  type Trigger,
} from "./automation-model";
import { NO_LIMITS, canSeeRow, redactProps, redactSchema, resolveBoardPerms, type BoardPerms } from "./board-model";
import { dbSchemaSchema } from "./db-validation";
import { addDays, dayOf, dependencyProperty, isComputed, isSubitemRow, matches, schemaForLevel, type DateValue, type DbSchema, type Props, type Row } from "./db-model";
import { noteDoneProperty } from "./notes-model";
import { isRowOpen } from "./db-compute";
import { can } from "./permissions";
import { maakBon, uitBon } from "./herstel";

/**
 * Automatiseringen uitvoeren (zie src/lib/automation-model.ts voor wat er kan).
 *
 * - Een automatisering draait met de rechten van wie hem het laatst opsloeg. Mag die iets niet (meer), dan mislukt
 *   die actie en staat dat in het logboek. Kolom- en groeprechten van het bord gelden dus ook voor automatiseringen.
 * - Wijzigingen door een automatisering kunnen weer andere automatiseringen starten, tot MAX_DEPTH diep: daarna
 *   stopt de ketting (tegen eindeloze lussen, zoals "als A dan B" en "als B dan A").
 * - Tijdtriggers (datum, elke dag/week/maand) controleert de server elke minuut (src/instrumentation.ts). Wat al is
 *   afgegaan staat in automation_fired, zodat niets twee keer draait, ook niet na een herstart.
 */

const MAX_DEPTH = 4;
const depth = new AsyncLocalStorage<number>();
const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

type Stored = typeof boardAutomations.$inferSelect;

type Rule = Pick<Stored, "id" | "name" | "enabled" | "level" | "trigger" | "conditions" | "actions">;

function parseStored(r: Rule): AutomationInput | null {
  const parsed = automationInput.safeParse({ name: r.name, enabled: r.enabled, level: r.level ?? undefined, trigger: r.trigger, conditions: r.conditions, actions: r.actions });
  return parsed.success ? parsed.data : null;
}

async function loadBoard(boardId: string) {
  const [row] = await db.select({ kind: pages.kind, dbSchema: pages.dbSchema, title: pages.title, deletedAt: pages.deletedAt, archivedAt: pages.archivedAt }).from(pages).where(eq(pages.id, boardId));
  if (row?.kind !== "database" || row.deletedAt) return null;
  const schema = dbSchemaSchema.safeParse(row.dbSchema);
  if (!schema.success || !schema.data.board) return null;
  return { schema: schema.data, title: row.title, archived: !!row.archivedAt };
}

async function peopleMap() {
  const rows = await db.select({ id: users.id, name: users.name }).from(users);
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

async function asUser(id: string): Promise<CurrentUser | null> {
  const u = await db.query.users.findFirst({ where: eq(users.id, id), columns: { id: true, isAdmin: true, active: true, name: true, email: true } });
  return u?.active ? u : null;
}

async function itemRow(rowId: string) {
  const [r] = await db
    .select({ id: pages.id, title: pages.title, props: pages.props, createdBy: pages.createdBy, deletedAt: pages.deletedAt, createdAt: pages.createdAt, updatedAt: pages.updatedAt })
    .from(pages)
    .where(eq(pages.id, rowId));
  return r ? { ...r, props: (r.props as Props | null) ?? {} } : null;
}

function conditionsHold(conditions: Condition[], schema: DbSchema, item: { title: string; props: Props } | null, me: string, today: string) {
  if (!conditions.length) return true;
  if (!item) return false;
  const row: Row = { id: "", title: item.title, props: item.props, createdAt: "", updatedAt: "" };
  return conditions.every((c) => matches(row, conditionSchema.parse(c), schema, { today, me }));
}

/** Het hoofditem van een subitem (R55), of null. */
function parentIdOf(schema: DbSchema, props: Props | null | undefined): string | null {
  const prop = schema.properties.find((p) => p.type === "relation" && p.subitems);
  const v = prop ? props?.[prop.id] : null;
  return Array.isArray(v) && typeof v[0] === "string" ? v[0] : null;
}

/**
 * Hoort het item bij deze automatisering (item of subitem), en kloppen de voorwaarden? Voorwaarden met `on: "parent"`
 * kijken naar het hoofditem.
 */
async function applies(a: AutomationInput, schema: DbSchema, item: { title: string; props: Props } | null, me: string, today: string) {
  if (item && !levelFits(a, schema, item.props)) return false;
  const own = a.conditions.filter((c) => !onParent(c));
  const parent = a.conditions.filter((c) => onParent(c));
  if (!conditionsHold(own, schema, item, me, today)) return false;
  if (!parent.length) return true;
  const parentId = item ? parentIdOf(schema, item.props) : null;
  const p = parentId ? await itemRow(parentId) : null;
  if (!p || p.deletedAt) return false;
  return conditionsHold(parent, schema, p, me, today);
}

// ---------------------------------------------------------------------------------------------
// Uitvoeren
// ---------------------------------------------------------------------------------------------

interface RunContext {
  automation: Stored;
  input: AutomationInput;
  boardId: string;
  boardTitle: string;
  schema: DbSchema;
  runner: CurrentUser;
  /** Welke kolommen en groepen de maker (runner) mag zien. */
  perms: BoardPerms;
  actor: CurrentUser;
  people: Record<string, string>;
  rowId: string | null;
  /** Het item is net verwijderd: alleen acties zonder item. */
  deleted?: boolean;
  /** Het moment waarop de automatisering draait (voor "vandaag" en {datum}). */
  now: Date;
}

async function recipientsOf(to: Recipients, ctx: RunContext): Promise<CurrentUser[]> {
  const ids = new Set(to.users);
  const item = ctx.rowId ? await itemRow(ctx.rowId) : null;
  // Op een subitem komen kolommen van het hoofditem (zoals de Eigenaar van de campagne) uit het hoofditem.
  const fromParent = ctx.input.level === "subitem" ? to.columns.filter((c) => ctx.schema.properties.find((p) => p.id === c)?.level === "item") : [];
  const parentId = fromParent.length && item ? parentIdOf(ctx.schema, item.props) : null;
  const parent = parentId ? await itemRow(parentId) : null;
  for (const c of to.columns) {
    const source = fromParent.includes(c) ? (parent && !parent.deletedAt ? parent : null) : item;
    for (const p of ((source?.props[c] as string[] | null) ?? [])) ids.add(p);
  }
  if (to.creator && item) ids.add(item.createdBy);
  if (to.actor) ids.add(ctx.actor.id);
  if (!ids.size) return [];
  const found = await db.select({ id: users.id, isAdmin: users.isAdmin, active: users.active, name: users.name, email: users.email }).from(users).where(inArray(users.id, [...ids]));
  // Alleen wie het item (of bij een verwijderd item: het bord) zelf ook mag openen, krijgt er iets over te horen.
  const page = ctx.rowId && !ctx.deleted ? ctx.rowId : ctx.boardId;
  const ok = await Promise.all(found.filter((u) => u.active).map((u) => getPageAccess(u, page).then(() => u, () => null)));
  return ok.filter((u): u is CurrentUser => Boolean(u));
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function automationMail(input: { subject: string; message: string; boardTitle: string; itemTitle: string | null; link: string; automation: string }) {
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const body = escapeHtml(input.message).replace(/\n/g, "<br>");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f1;padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e6eadf;border-radius:14px">
<tr><td style="padding:24px 28px 8px;font:600 11px/1.4 ${font};letter-spacing:.06em;text-transform:uppercase;color:#5f625c">Homebase · ${escapeHtml(input.boardTitle)}</td></tr>
<tr><td style="padding:0 28px;font:600 20px/1.35 ${font};color:#161616">${escapeHtml(input.subject)}</td></tr>
<tr><td style="padding:14px 28px 4px;font:400 15px/1.6 ${font};color:#161616">${body}</td></tr>
${input.itemTitle ? `<tr><td style="padding:10px 28px 0;font:400 14px/1.5 ${font};color:#5f625c">Item: <b style="color:#161616">${escapeHtml(input.itemTitle)}</b></td></tr>` : ""}
<tr><td style="padding:20px 28px 8px"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:11px 18px;border-radius:10px;background:#568100;color:#ffffff;font:600 14px/1 ${font};text-decoration:none">Openen in Homebase</a></td></tr>
<tr><td style="padding:12px 28px 24px;font:400 12px/1.5 ${font};color:#5f625c">Verstuurd door de automatisering "${escapeHtml(input.automation)}" op het bord ${escapeHtml(input.boardTitle)}.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${input.subject}\n\n${input.message}\n\n${input.itemTitle ? `Item: ${input.itemTitle}\n` : ""}Openen: ${input.link}\n\nVerstuurd door de automatisering "${input.automation}" op het bord ${input.boardTitle}.`;
  return { html, text };
}

/** Waarden van kolommen met dezelfde naam en hetzelfde type overnemen naar een ander bord (opties op naam). */
function copyValuesTo(from: DbSchema, to: DbSchema, props: Props): Props {
  const out: Props = {};
  for (const p of from.properties) {
    if (from.board?.groupProperty === p.id || isComputed(p.type)) continue;
    const q = to.properties.find((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.type === p.type && to.board?.groupProperty !== x.id);
    if (!q || props[p.id] === undefined) continue;
    const v = props[p.id];
    if (p.type === "select" || p.type === "status") out[q.id] = q.options?.find((o) => o.name === p.options?.find((x) => x.id === v)?.name)?.id ?? null;
    else if (p.type === "multiSelect") out[q.id] = ((v as string[]) ?? []).map((id) => q.options?.find((o) => o.name === p.options?.find((x) => x.id === id)?.name)?.id).filter((x): x is string => Boolean(x));
    else out[q.id] = v;
  }
  return out;
}

async function runAction(a: Action, ctx: RunContext): Promise<string> {
  const dbs = await import("./databases");
  const today = localParts(ctx.now).day;
  // Het item dat de automatisering startte: dat is {item} in teksten.
  const source = ctx.rowId ? await itemRow(ctx.rowId) : null;
  let item = source;
  // R55: deze actie gaat over het hoofditem van het subitem.
  if (onParent(a) && item) {
    const parentId = parentIdOf(ctx.schema, item.props);
    item = parentId ? await itemRow(parentId) : null;
    if (!item || item.deletedAt) return `overgeslagen (${describeAction(a, ctx.schema, ctx.people)}: geen hoofditem)`;
  }
  const needsItem = !BOARD_ACTIONS.has(a.type);
  if (needsItem && (!item || item.deletedAt || ctx.deleted)) return `overgeslagen (${describeAction(a, ctx.schema, ctx.people)}: geen item)`;
  // Teksten en overgenomen waarden: alleen de kolommen en groepen die de maker zelf ziet.
  const tctx: TemplateContext = {
    item: source && (!source.deletedAt || ctx.deleted) ? { id: source.id, title: source.title, props: redactProps(source.props, ctx.perms) } : null,
    boardTitle: ctx.boardTitle,
    actorName: ctx.actor.name,
    people: ctx.people,
    schema: redactSchema(ctx.schema, ctx.perms),
    today,
    appUrl: appUrl(),
  };
  const set = (props: Props, title?: string) => dbs.updateRow(ctx.runner, item!.id, { props, title }, { via: ctx.input.name || "Automatisering" });

  switch (a.type) {
    case "setValue":
      await set({ [a.column]: a.value as Props[string] });
      break;
    case "clear":
      await set({ [a.column]: null });
      break;
    case "setDate":
      await set({ [a.column]: { start: addDays(today, a.days) } });
      break;
    case "shiftDate": {
      const cur = item!.props[a.column] as DateValue | null;
      if (!cur?.start) return `overgeslagen (${describeAction(a, ctx.schema, ctx.people)}: datum is leeg)`;
      const shift = (s: string) => addDays(s.slice(0, 10), a.days) + s.slice(10);
      await set({ [a.column]: { start: shift(cur.start), ...(cur.end ? { end: shift(cur.end) } : {}) } });
      break;
    }
    case "increment": {
      const cur = item!.props[a.column];
      await set({ [a.column]: (typeof cur === "number" ? cur : 0) + a.by });
      break;
    }
    case "moveToGroup":
      await set({ [ctx.schema.board!.groupProperty]: a.group });
      break;
    case "archive": {
      const lib = await import("./archive");
      const from = (item!.props[ctx.schema.board!.groupProperty] as string | null | undefined) ?? null;
      await set({ [ctx.schema.board!.groupProperty]: await lib.ensureArchiveGroup(ctx.boardId) });
      await lib.markArchived(item!.id, ctx.actor.id, from);
      break;
    }
    case "assign": {
      const who = a.who === "creator" ? [item!.createdBy] : a.who === "actor" ? [ctx.actor.id] : (a.users ?? []);
      const cur = a.mode === "replace" ? [] : ((item!.props[a.column] as string[] | null) ?? []);
      await set({ [a.column]: [...new Set([...cur, ...who])] });
      break;
    }
    case "notify": {
      const to = await recipientsOf(a.to, ctx);
      if (!to.length) return "melding: niemand om te melden";
      const { notify } = await import("./notifications");
      await notify({
        userIds: to.map((u) => u.id),
        actor: ctx.runner,
        kind: "automation",
        pageId: item && !ctx.deleted ? item.id : ctx.boardId,
        details: { message: renderTemplate(a.message || "{item} is bijgewerkt", tctx).slice(0, 500), automation: ctx.input.name || "Automatisering", boardId: ctx.boardId },
        allowSelf: true,
      });
      return `melding naar ${to.map((u) => u.name).join(", ")}`;
    }
    case "email": {
      const { mailConfig, sendMail } = await import("./mail");
      const cfg = mailConfig();
      if (!cfg) throw new AccessError("Mail versturen staat op deze server niet ingesteld.");
      const to = await recipientsOf(a.to, ctx);
      if (!to.length) return "e-mail: niemand om te mailen";
      const subject = renderTemplate(a.subject || "{item}", tctx).slice(0, 150);
      const message = renderTemplate(a.message, tctx);
      const link = item && !ctx.deleted ? `${appUrl()}/p/${item.id}` : `${appUrl()}/p/${ctx.boardId}`;
      const mail = automationMail({ subject, message, boardTitle: ctx.boardTitle, itemTitle: tctx.item?.title ?? null, link, automation: ctx.input.name || "Automatisering" });
      for (const u of to) await sendMail(cfg, { to: u.email, subject, ...mail });
      return `e-mail naar ${to.map((u) => u.name).join(", ")}`;
    }
    case "teams": {
      const { isTeamsWorkflowUrl, teamsPayload } = await import("./teams");
      if (!isTeamsWorkflowUrl(a.url)) throw new AccessError("De Teams-link klopt niet (meer).");
      const link = item && !ctx.deleted ? `${appUrl()}/p/${item.id}` : `${appUrl()}/p/${ctx.boardId}`;
      const body = teamsPayload({ message: renderTemplate(a.message || "{item} is bijgewerkt", tctx).slice(0, 1000), boardTitle: ctx.boardTitle, itemTitle: tctx.item?.title ?? null, link, automation: ctx.input.name || "Automatisering" });
      // Geen omleidingen volgen: de server post alleen naar de Microsoft-host die gecontroleerd is.
      const res = await fetch(a.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Teams antwoordde met ${res.status}. Klopt de link van de workflow nog?`);
      return `bericht naar Teams${a.channel ? ` (${a.channel})` : ""}`;
    }
    case "createItem": {
      const target = a.boardId ?? ctx.boardId;
      const targetBoard = target === ctx.boardId ? { schema: ctx.schema } : await loadTarget(target);
      let props: Props = a.copyValues && tctx.item ? copyValuesTo(tctx.schema, targetBoard.schema, tctx.item.props) : {};
      if (a.group && targetBoard.schema.board) props = { ...props, [targetBoard.schema.board.groupProperty]: a.group };
      const row = await dbs.createRow(ctx.runner, target, { title: renderTemplate(a.name || "{item}", tctx).slice(0, 300), props });
      return `item "${row.title}" gemaakt`;
    }
    case "duplicate": {
      const props: Props = {};
      for (const p of ctx.schema.properties) if (!isComputed(p.type) && item!.props[p.id] !== undefined) props[p.id] = item!.props[p.id];
      if (a.group) props[ctx.schema.board!.groupProperty] = a.group;
      await dbs.createRow(ctx.runner, ctx.boardId, { title: `${item!.title} (kopie)`.slice(0, 300), props });
      break;
    }
    case "delete":
      await dbs.deleteRow(ctx.runner, item!.id);
      break;
    case "addUpdate": {
      // Een echte update (reactie) op het item, zoals in Monday; volgers van het item krijgen een melding.
      const { addComment } = await import("./comments");
      await addComment(ctx.runner, item!.id, { body: renderTemplate(a.text, tctx).slice(0, 5000) || "…" }, { automation: ctx.input.name || "Automatisering" });
      break;
    }
    case "rename":
      await set({}, renderTemplate(a.name, tctx).slice(0, 300));
      break;
    case "complete": {
      const scoped = schemaForLevel(ctx.schema, isSubitemRow(ctx.schema, item!.props));
      const status = scoped.properties.find((p) => p.type === "status" && p.id !== ctx.schema.board?.groupProperty);
      if (status) {
        const done = status.options?.find((o) => o.group === "done");
        if (!done) throw new AccessError(`"${status.name}" heeft geen optie in de groep Klaar.`);
        if (item!.props[status.id] === done.id) return `overgeslagen (${describeAction(a, ctx.schema, ctx.people)}: staat al op klaar)`;
        await set({ [status.id]: done.id });
        break;
      }
      const box = noteDoneProperty(scoped);
      if (!box) throw new AccessError("Dit bord heeft geen status en geen vinkje Klaar.");
      if (item!.props[box.id] === true) return `overgeslagen (${describeAction(a, ctx.schema, ctx.people)}: staat al op klaar)`;
      await set({ [box.id]: true });
      break;
    }
    case "todo": {
      const to = await recipientsOf(a.to, ctx);
      if (!to.length) return "to-do: niemand die het item mag zien";
      const notes = await import("./notes");
      let day = a.dateColumn && tctx.item ? dayOf(tctx.item.props[a.dateColumn] ?? null) : null;
      if (!day && typeof a.days === "number") day = addDays(today, a.days);
      const title = renderTemplate(a.title || "{item}", tctx).slice(0, 300).trim() || "To-do";
      // Een link met het id van het item: zo staat de to-do bij het item onder Notities (verwijzingen).
      const md = (s: string) => s.replace(/([\\[\]()*_`#<>])/g, "\\$1");
      const where = tctx.item && !ctx.deleted ? ` bij [${md(tctx.item.title || "Naamloos")}](${appUrl()}/p/${tctx.item.id})` : "";
      const markdown = `Van de automatisering "${md(ctx.input.name || "Automatisering")}" op het bord [${md(ctx.boardTitle || "Bord")}](${appUrl()}/p/${ctx.boardId})${where}.`;
      for (const u of to) await notes.quickAddTask(u, title, day, markdown);
      return `to-do "${title}" voor ${to.map((u) => u.name).join(", ")}`;
    }
    case "meeting": {
      const { mailConfig, sendMail } = await import("./mail");
      const cfg = mailConfig();
      if (!cfg) throw new AccessError("Mail versturen staat op deze server niet ingesteld.");
      const when = redactProps(item!.props, ctx.perms)[a.dateColumn] as DateValue | null;
      if (!when?.start) return `overgeslagen (${describeAction(a, ctx.schema, ctx.people)}: datum is leeg)`;
      const to = await recipientsOf(a.to, ctx);
      if (!to.length) return "uitnodiging: niemand die het item mag zien";
      const { buildInvite } = await import("./ics");
      const subject = renderTemplate(a.title || "{item}", tctx).slice(0, 150).trim() || "Afspraak";
      const message = renderTemplate(a.message, tctx);
      const link = `${appUrl()}/p/${item!.id}`;
      const invite = buildInvite({
        // Vast per automatisering en item: een nieuwe datum werkt dezelfde afspraak bij.
        uid: `${ctx.automation.id}.${item!.id}@homebase`,
        sequence: Math.max(0, Math.floor((ctx.now.getTime() - Date.UTC(2026, 0, 1)) / 1000)),
        organizer: { name: cfg.fromName, email: cfg.from },
        attendees: to.map((u) => ({ name: u.name, email: u.email })),
        title: subject,
        description: `${message}\n\n${link}`.trim(),
        url: link,
        start: when.start,
        end: when.end ?? null,
        minutes: a.minutes,
        now: ctx.now,
      });
      const mail = automationMail({ subject, message, boardTitle: ctx.boardTitle, itemTitle: tctx.item?.title ?? null, link, automation: ctx.input.name || "Automatisering" });
      for (const u of to) await sendMail(cfg, { to: u.email, subject, ...mail, invite });
      return `uitnodiging naar ${to.map((u) => u.name).join(", ")}`;
    }
    case "webhook": {
      const { isWebhookUrl, webhookPayload } = await import("./webhook-model");
      if (!isWebhookUrl(a.url)) throw new AccessError("Het webhook-adres is niet (meer) toegestaan.");
      const { postWebhook } = await import("./webhook");
      const link = (id: string) => `${appUrl()}/p/${id}`;
      const payload = webhookPayload(
        {
          automation: { id: ctx.automation.id, name: ctx.input.name || "Automatisering" },
          board: { id: ctx.boardId, title: ctx.boardTitle, url: link(ctx.boardId) },
          item: tctx.item ? { id: tctx.item.id, title: tctx.item.title, url: link(tctx.item.id), values: visibleValues(ctx, tctx.item.props) } : null,
          actor: { name: ctx.actor.name },
          message: renderTemplate(a.message || "{item} is bijgewerkt door {wie}.", tctx).slice(0, 1000),
        },
        ctx.now,
      );
      const status = await postWebhook(a.url, payload, a.secret || null);
      if (status < 200 || status >= 300) throw new Error(`De webhook antwoordde met ${status}.`);
      break;
    }
  }
  return describeAction(a, ctx.schema, ctx.people);
}

/** De waarden van een item als tekst per kolomnaam, zonder kolommen die de eigenaar van de automatisering niet ziet. */
function visibleValues(ctx: RunContext, props: Props): Record<string, string> {
  const scoped = schemaForLevel(ctx.schema, isSubitemRow(ctx.schema, props));
  const out: Record<string, string> = {};
  for (const p of scoped.properties) {
    if (ctx.perms.hiddenColumns.has(p.id) || p.type === "relation" || out[p.name] !== undefined) continue;
    const text = valueText(p, props[p.id], ctx.people);
    if (text) out[p.name] = text.slice(0, 2000);
  }
  return out;
}

async function loadTarget(boardId: string) {
  const [row] = await db.select({ kind: pages.kind, dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, boardId));
  if (row?.kind !== "database") throw new AccessError("Het doelbord bestaat niet (meer).");
  return { schema: dbSchemaSchema.parse(row.dbSchema) };
}

async function logRun(automationId: string, rowId: string | null, status: "ok" | "error" | "skipped", message: string) {
  await db.insert(automationRuns).values({ automationId, rowId, status, message: message.slice(0, 2000) });
  await db
    .update(boardAutomations)
    .set(
      status === "skipped"
        ? { lastRunAt: new Date() }
        : { lastRunAt: new Date(), runCount: sql`${boardAutomations.runCount} + 1`, lastError: status === "error" ? message.slice(0, 500) : null },
    )
    .where(eq(boardAutomations.id, automationId));
}

/** Eén automatisering uitvoeren voor één item (of zonder item). Fouten komen in het logboek, niet bij de gebruiker. */
async function execute(ctx: RunContext) {
  const level = depth.getStore() ?? 0;
  if (level >= MAX_DEPTH) {
    await logRun(ctx.automation.id, ctx.rowId, "skipped", "Gestopt: te veel automatiseringen achter elkaar (mogelijk een lus).");
    return;
  }
  // Een item in een groep die de maker niet ziet, bestaat voor deze automatisering niet.
  if (ctx.rowId && ctx.perms.hiddenGroups.size) {
    const item = await itemRow(ctx.rowId);
    if (item && !canSeeRow(ctx.schema, ctx.perms, item.props)) {
      await logRun(ctx.automation.id, ctx.rowId, "skipped", "Overgeslagen: wie deze automatisering maakte, mag dit item niet zien.");
      return;
    }
  }
  await depth.run(level + 1, async () => {
    const done: string[] = [];
    const errors: string[] = [];
    for (const a of ctx.input.actions) {
      try {
        done.push(await runAction(a, ctx));
      } catch (e) {
        const msg = e instanceof Error && (e instanceof AccessError || e.name === "MailError") ? e.message : "onverwachte fout";
        if (!(e instanceof AccessError)) console.error("Automatisering: actie mislukt", e);
        errors.push(`${describeAction(a, ctx.schema, ctx.people)}: ${msg}`);
      }
    }
    await logRun(ctx.automation.id, ctx.rowId, errors.length ? "error" : "ok", [...done, ...errors.map((e) => `Mislukt: ${e}`)].join("; "));
  });
}

async function contextFor(r: Stored, input: AutomationInput, boardId: string, board: { schema: DbSchema; title: string }, actor: CurrentUser | null, rowId: string | null, people: Record<string, string>, now = new Date()): Promise<RunContext | null> {
  const runner = await asUser(r.createdBy);
  if (!runner) {
    await logRun(r.id, rowId, "error", "Wie deze automatisering maakte, is niet meer actief. Sla hem opnieuw op om hem over te nemen.");
    return null;
  }
  // Heeft de maker het bord nog? Anders niets doen.
  const access = await getPageAccess(runner, boardId).catch(() => null);
  if (!access || !can.edit(access.level)) {
    await logRun(r.id, rowId, "error", "Wie deze automatisering maakte, mag dit bord niet (meer) bewerken.");
    return null;
  }
  const perms = can.manage(access.level) ? NO_LIMITS : resolveBoardPerms(await loadBoardRules(boardId), runner.id, false);
  return { automation: r, input, boardId, boardTitle: board.title, schema: board.schema, runner, perms, actor: actor ?? runner, people, rowId, now };
}

// ---------------------------------------------------------------------------------------------
// Gebeurtenissen (vanuit src/lib/databases.ts)
// ---------------------------------------------------------------------------------------------

/** Geeft aan of een regel op het item zelf is uitgevoerd. */
export async function onItemEvent(input: { boardId: string; rowId: string; actor: CurrentUser; event: ItemEvent }) {
  const list = await db
    .select()
    .from(boardAutomations)
    .where(and(
      eq(boardAutomations.pageId, input.boardId),
      eq(boardAutomations.enabled, true),
      sql`(${boardAutomations.trigger} ->> 'type') NOT IN ('button', 'dateArrives', 'recurring')`,
    ));
  if (!list.length) return false;
  const board = await loadBoard(input.boardId);
  if (!board) return false;
  let names: ReturnType<typeof peopleMap> | undefined;
  const people = () => names ??= peopleMap();
  const parsed = list.map((r) => ({ r, a: parseStored(r) })).filter((x): x is { r: Stored; a: AutomationInput } => Boolean(x.a));
  const ran = await dispatch(parsed, input.boardId, board, people, input.actor, input.rowId, input.event);
  // 4.7: ging dit item net op klaar, dan kan dat een hoofditem ("alle subitems klaar") of een wachtend item ("alles
  // waar het op wacht is klaar") laten afgaan. Alleen uitzoeken als er zo'n automatisering is.
  const wants = (type: string) => parsed.some((x) => x.a.trigger.type === type);
  if (input.event.kind !== "updated" || !input.event.before || (!wants("subitemsDone") && !wants("dependencyDone"))) return ran;
  if (!isRowOpen(board.schema, input.event.before.props) || isRowOpen(board.schema, input.event.after.props)) return ran;
  if (wants("subitemsDone")) {
    const parentId = parentIdOf(board.schema, input.event.after.props);
    const parent = parentId ? await itemRow(parentId) : null;
    const sub = board.schema.properties.find((p) => p.type === "relation" && p.subitems);
    if (parent && !parent.deletedAt && sub && await allFinished(board.schema, input.boardId,
      ne(pages.id, parent.id), eq(pages.kind, "row"),
      sql`${pages.props} -> ${sub.id} @> ${JSON.stringify([parent.id])}::jsonb`,
    )) {
      await dispatch(parsed, input.boardId, board, people, input.actor, parent.id, { kind: "subitemsDone", before: null, after: { title: parent.title, props: parent.props } });
    }
  }
  const dep = wants("dependencyDone") ? dependencyProperty(board.schema, input.boardId) : null;
  if (dep) {
    const waiting = await db
      .select({ id: pages.id, title: pages.title, props: pages.props })
      .from(pages)
      .where(and(eq(pages.parentId, input.boardId), eq(pages.kind, "row"), isNull(pages.deletedAt), sql`${pages.props} -> ${dep.id} @> ${JSON.stringify([input.rowId])}::jsonb`));
    for (const w of waiting) {
      const props = (w.props as Props | null) ?? {};
      const deps = Array.isArray(props[dep.id]) ? (props[dep.id] as string[]) : [];
      if (deps.length && await allFinished(board.schema, input.boardId, inArray(pages.id, deps))) {
        await dispatch(parsed, input.boardId, board, people, input.actor, w.id, { kind: "dependencyDone", before: null, after: { title: w.title, props } });
      }
    }
  }
  return ran;
}

/** Alle automatiseringen van het bord die op deze gebeurtenis passen, uitvoeren. */
async function dispatch(
  list: { r: Stored; a: AutomationInput }[],
  boardId: string,
  board: { schema: DbSchema; title: string },
  people: typeof peopleMap,
  actor: CurrentUser,
  rowId: string,
  event: ItemEvent,
) {
  const today = localParts(new Date()).day;
  let ran = false;
  for (const { r, a } of list) {
    if (!eventMatches(a.trigger, board.schema, event)) continue;
    if (!(await applies(a, board.schema, event.after, r.createdBy, today))) continue;
    const ctx = await contextFor(r, a, boardId, board, actor, rowId, await people());
    if (!ctx) continue;
    await execute({ ...ctx, deleted: event.kind === "deleted" });
    ran = true;
  }
  return ran;
}

/** Zijn al deze items klaar (en is er minstens één)? Verwijderde items tellen niet mee. */
async function allFinished(schema: DbSchema, boardId: string, ...conditions: SQL[]): Promise<boolean> {
  const rows = await db
    .select({ props: pages.props })
    .from(pages)
    .where(and(eq(pages.parentId, boardId), isNull(pages.deletedAt), ...conditions));
  return rows.length > 0 && rows.every((r) => !isRowOpen(schema, (r.props as Props | null) ?? {}));
}

/** Een knop op een item: wie mag bewerken, mag hem indrukken. */
export async function runButton(user: CurrentUser, automationId: string, rowId: string) {
  const r = await db.query.boardAutomations.findFirst({ where: eq(boardAutomations.id, automationId) });
  const a = r && parseStored(r);
  if (!r || !a || a.trigger.type !== "button") throw new AccessError("Deze knop bestaat niet (meer).");
  if (!r.enabled) throw new AccessError("Deze automatisering staat uit.");
  const access = await requirePageLevel(user, rowId, can.edit);
  if (access.page.parentId !== r.pageId) throw new AccessError("Deze knop hoort bij een ander bord.");
  const board = await loadBoard(r.pageId);
  if (!board) throw new AccessError("Dit bord bestaat niet (meer).");
  const item = await itemRow(rowId);
  if (!(await applies(a, board.schema, item, r.createdBy, localParts(new Date()).day))) {
    await logRun(r.id, rowId, "skipped", "Niet uitgevoerd: het item voldoet niet aan de voorwaarden.");
    return { ran: false, message: "Dit item voldoet niet aan de voorwaarden van deze knop." };
  }
  const ctx = await contextFor(r, a, r.pageId, board, user, rowId, await peopleMap());
  if (!ctx) return { ran: false, message: "De automatisering kon niet draaien; zie het logboek." };
  await execute(ctx);
  const [last] = await db.select({ status: automationRuns.status, message: automationRuns.message }).from(automationRuns).where(eq(automationRuns.automationId, r.id)).orderBy(desc(automationRuns.at)).limit(1);
  return { ran: last?.status === "ok", message: last?.message ?? "" };
}

// ---------------------------------------------------------------------------------------------
// Tijdtriggers (elke minuut vanuit src/instrumentation.ts)
// ---------------------------------------------------------------------------------------------

/** Was de automatisering vandaag pas ná het tijdstip gemaakt of gewijzigd? Dan begint hij morgen. */
function changedAfter(r: Stored, local: { day: string }, time: string) {
  const u = localParts(r.updatedAt);
  return u.day === local.day && u.time >= time;
}

async function claim(automationId: string, key: string) {
  const rows = await db.insert(automationFired).values({ automationId, key }).onConflictDoNothing().returning({ key: automationFired.key });
  return rows.length > 0;
}

export async function runScheduledAutomations(now = new Date()) {
  const local = localParts(now);
  const fireKey = `p:${local.day}`;
  // Deze controle loopt elke minuut. Lees alleen tijdregels die nu aan de beurt kunnen zijn.
  // Ook na deze voorselectie beslist de unieke claim wie de acties daadwerkelijk mag uitvoeren.
  const list = await db
    .select()
    .from(boardAutomations)
    .where(and(
      eq(boardAutomations.enabled, true),
      sql`(${boardAutomations.trigger} ->> 'time') collate "C" <= ${local.time}`,
      sql`(${boardAutomations.trigger} ->> 'type' = 'dateArrives' or (
        ${boardAutomations.trigger} ->> 'type' = 'recurring' and not exists (
          select 1 from ${automationFired}
          where ${automationFired.automationId} = ${boardAutomations.id} and ${automationFired.key} = ${fireKey}
        )
      ))`,
    ));
  let ran = 0;
  let people: Record<string, string> | null = null;
  for (const r of list) {
    const a = parseStored(r);
    if (!a) continue;
    const t = a.trigger as Extract<Trigger, { type: "dateArrives" | "recurring" }>;
    if (t.type === "recurring" && !recurringDue(t, local)) continue;
    const skipToday = changedAfter(r, local, t.time);

    if (t.type === "recurring") {
      const board = await loadBoard(r.pageId);
      // Gearchiveerd bord (R40): tijdautomatiseringen slapen tot het bord terug is.
      if (!board || board.archived) continue;
      if (!(await claim(r.id, fireKey)) || skipToday) continue;
      people ??= await peopleMap();
      if (t.perItem) {
        const rows = (await db
          .select({ id: pages.id, title: pages.title, props: pages.props })
          .from(pages)
          .where(and(eq(pages.parentId, r.pageId), eq(pages.kind, "row"), isNull(pages.deletedAt)))) as { id: string; title: string; props: Props | null }[];
        // Gearchiveerde items (en hun subitems) doen niet meer mee (1.64).
        const archived = archivedRowsOf(board.schema, r.pageId, rows);
        for (const row of rows) {
          if (archived.has(row.id)) continue;
          if (!(await applies(a, board.schema, { title: row.title, props: row.props ?? {} }, r.createdBy, local.day))) continue;
          const ctx = await contextFor(r, a, r.pageId, board, null, row.id, people, now);
          if (!ctx) break;
          await execute(ctx);
          ran++;
        }
      } else {
        const ctx = await contextFor(r, a, r.pageId, board, null, null, people, now);
        if (ctx) {
          await execute(ctx);
          ran++;
        }
      }
      continue;
    }

    const itemDay = itemDayFor(local.day, t.offsetDays);
    // Filter datum en "al afgegaan" direct in SQL: op rustige minuten komen 0 rijen terug zonder het hele bord te laden.
    const rows = (await db
      .select({ id: pages.id, title: pages.title, props: pages.props })
      .from(pages)
      .where(
        and(
          eq(pages.parentId, r.pageId),
          eq(pages.kind, "row"),
          isNull(pages.deletedAt),
          sql`left(${pages.props} -> ${t.column} ->> 'start', 10) = ${itemDay}`,
          sql`NOT EXISTS (SELECT 1 FROM app_homebase.automation_fired f WHERE f.automation_id = ${r.id} AND f.key = ${pages.id}::text || ':' || ${itemDay})`,
        ),
      )) as { id: string; title: string; props: Props | null }[];
    if (!rows.length) continue;
    const board = await loadBoard(r.pageId);
    if (!board || board.archived) continue;
    people ??= await peopleMap();
    // Gearchiveerd (1.64): alleen de rijen van vandaag nakijken.
    const archived = await archivedRowIds(rows.map((x) => x.id));
    for (const row of rows) {
      const props = row.props ?? {};
      if (archived.has(row.id)) continue;
      if (dayOf(props[t.column] ?? null) !== itemDay || !levelFits(a, board.schema, props)) continue;
      if (!(await claim(r.id, `${row.id}:${itemDay}`)) || skipToday) continue;
      if (!(await applies(a, board.schema, { title: row.title, props }, r.createdBy, local.day))) continue;
      const ctx = await contextFor(r, a, r.pageId, board, null, row.id, people, now);
      if (!ctx) break;
      await execute(ctx);
      ran++;
    }
  }
  return { ran };
}

// ---------------------------------------------------------------------------------------------
// Beheren
// ---------------------------------------------------------------------------------------------

async function boardFor(user: CurrentUser, boardId: string) {
  const access = await getPageAccess(user, boardId);
  if (access.page.kind !== "database") throw new AccessError("Dit is geen bord.");
  const schema = dbSchemaSchema.parse(access.page.dbSchema);
  if (!schema.board) throw new AccessError("Automatiseringen bestaan alleen op borden.");
  const perms = can.manage(access.level) ? NO_LIMITS : resolveBoardPerms(await loadBoardRules(boardId), user.id, false);
  return { access, schema, perms };
}

/** Mag deze gebruiker alles zien waar de automatisering naar verwijst? */
function visibleTo(a: AutomationInput, schema: DbSchema, perms: ReturnType<typeof resolveBoardPerms>) {
  if (perms.manage) return true;
  const refs = referencedTargets(a, schema);
  return ![...refs.columns].some((c) => perms.hiddenColumns.has(c)) && ![...refs.groups].some((g) => perms.hiddenGroups.has(g));
}

function toAutomation(r: Stored, a: AutomationInput, names: Record<string, string>): Automation {
  return {
    ...a,
    id: r.id,
    createdBy: r.createdBy,
    createdByName: names[r.createdBy] ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    runCount: r.runCount,
    lastError: r.lastError,
  };
}

export async function listAutomations(user: CurrentUser, boardId: string, { sentences = false } = {}) {
  const { access, schema, perms } = await boardFor(user, boardId);
  const rows = await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, boardId)).orderBy(boardAutomations.createdAt);
  // De maker blijft vermeld na uitdiensttreding. De zinnen in de API
  // gebruiken alleen actieve collega's en het afgeschermde schema.
  const creators = [...new Set(rows.map((r) => r.createdBy))];
  const people = creators.length ? await db.select({ id: users.id, name: users.name, active: users.active }).from(users)
    .where(or(inArray(users.id, creators), sentences ? eq(users.active, true) : undefined)) : [];
  const names = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const readable = sentences ? redactSchema(schema, perms) : null;
  const active = sentences ? Object.fromEntries(people.filter((p) => p.active).map((p) => [p.id, p.name])) : {};
  const out: (Automation & { canChange: boolean; sentence?: string })[] = [];
  let hidden = 0;
  for (const r of rows) {
    const a = parseStored(r);
    if (!a) continue;
    if (!visibleTo(a, schema, perms)) {
      hidden++;
      continue;
    }
    const canChange = can.edit(access.level) && (r.createdBy === user.id || can.manage(access.level));
    const shown = toAutomation(r, a, names);
    // De link van een Teams-workflow is geheim (wie hem heeft, kan in het kanaal posten): alleen voor wie mag wijzigen.
    // Net zo voor het adres en de sleutel van een webhook.
    if (!canChange) {
      shown.actions = shown.actions.map((x) =>
        x.type === "teams" ? { ...x, url: maskTeamsUrl(x.url) } : x.type === "webhook" ? { ...x, url: maskWebhookUrl(x.url), secret: x.secret ? "••••" : undefined } : x,
      );
    }
    out.push({ ...shown, canChange, ...(readable ? { sentence: describeAutomation(shown, readable, active) } : {}) });
  }
  return { automations: out, hidden, canCreate: can.edit(access.level) && !access.page.deletedAt, canManage: can.manage(access.level), me: user.id };
}

// ---------------------------------------------------------------------------------------------
// Recepten (plan 4.7; de recepten zelf staan in src/lib/automation-recipes.ts)
// ---------------------------------------------------------------------------------------------

async function recipeState(user: CurrentUser, boardId: string) {
  const { access, schema } = await boardFor(user, boardId);
  const { recipesFor, recipeSignature } = await import("./automation-recipes");
  const rows = await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, boardId));
  const active = new Set(rows.map(parseStored).filter((a): a is AutomationInput => Boolean(a)).map(recipeSignature));
  const recipes = recipesFor(schema, { boardId, me: user.id }).map((r) => ({ ...r, active: active.has(recipeSignature(r.draft)) }));
  return { recipes, canCreate: can.edit(access.level) && !access.page.deletedAt, title: access.page.title };
}

/** De recepten die op dit bord passen, en of ze er al aan staan. */
export async function boardRecipes(user: CurrentUser, boardId: string) {
  const { recipes, canCreate, title } = await recipeState(user, boardId);
  return { boardId, boardTitle: title, canCreate, recipes: recipes.map(({ draft: _d, ...r }) => r) };
}

/** Een recept met één klik aanzetten. Recepten met een link (Teams, webhook) gaan via de bouwer. */
export async function addRecipe(user: CurrentUser, boardId: string, recipeId: string) {
  const { recipes, canCreate } = await recipeState(user, boardId);
  if (!canCreate) throw new AccessError("Je mag dit bord niet bewerken, dus ook geen automatiseringen maken.");
  const r = recipes.find((x) => x.id === recipeId);
  if (!r) throw new AccessError("Dit recept past niet op dit bord (er mist bijvoorbeeld een datumkolom, subitems of de kolom Wacht op).");
  if (r.needsInput) throw new AccessError("Voor dit recept moet je nog een link invullen. Open het bij Automatiseringen op het bord.");
  if (r.active) throw new AccessError("Dit recept staat al aan op dit bord.");
  return saveAutomation(user, boardId, r.draft);
}

/** Voor de bordkop telt elke regel mee. Alleen van actieve knoppen zijn
 * de voorwaarden en acties nodig om hun zichtbaarheid te kunnen controleren. */
export async function loadBoardAutomations(boardId: string) {
  const [summary] = await db.select({
    automationCount: sql<number>`count(*)::int`,
    rules: sql<Rule[] | null>`jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'enabled', enabled, 'level', level,
      'trigger', trigger, 'conditions', conditions, 'actions', actions
    )) FILTER (WHERE enabled AND trigger ->> 'type' = 'button')`,
  }).from(boardAutomations).where(eq(boardAutomations.pageId, boardId));
  return summary;
}

export function summarizeBoardAutomations(
  { rules, automationCount }: Awaited<ReturnType<typeof loadBoardAutomations>>,
  schema: DbSchema,
  perms: ReturnType<typeof resolveBoardPerms>,
) {
  const buttons = (rules ?? []).flatMap((r) => {
    const a = parseStored(r);
    return a && a.trigger.type === "button" && visibleTo(a, schema, perms) ? [{ id: r.id, label: a.trigger.label || "Uitvoeren" }] : [];
  });
  return { buttons, automationCount };
}

/** Controleert of de gebruiker alles waarnaar de automatisering verwijst, mag gebruiken. */
async function validate(user: CurrentUser, boardId: string, a: AutomationInput, schema: DbSchema, perms: ReturnType<typeof resolveBoardPerms>) {
  const gp = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  const colIds = new Set(schema.properties.map((p) => p.id));
  const refs = referencedTargets(a, schema);
  for (const c of refs.columns) {
    if (!colIds.has(c) || perms.hiddenColumns.has(c)) throw new AccessError("De automatisering verwijst naar een kolom die niet (meer) bestaat.");
  }
  for (const g of refs.groups) {
    if (!gp.options?.some((o) => o.id === g) || perms.hiddenGroups.has(g)) throw new AccessError("De automatisering verwijst naar een groep die niet (meer) bestaat.");
  }
  for (const x of a.actions) {
    if ("column" in x && x.column !== gp.id && perms.readOnlyColumns.has(x.column)) {
      throw new AccessError(`Je mag "${schema.properties.find((p) => p.id === x.column)?.name}" zelf niet aanpassen, dus een automatisering van jou ook niet.`);
    }
    if ((x.type === "moveToGroup" && perms.readOnlyGroups.has(x.group)) || (x.type === "setValue" && x.column === gp.id && typeof x.value === "string" && perms.readOnlyGroups.has(x.value))) {
      throw new AccessError("Je mag geen items in die groep zetten, dus een automatisering van jou ook niet.");
    }
    if ("column" in x) {
      const p = schema.properties.find((q) => q.id === x.column)!;
      if (isComputed(p.type)) throw new AccessError(`"${p.name}" rekent Homebase zelf uit; die kan een automatisering niet invullen.`);
      if ((x.type === "setDate" || x.type === "shiftDate") && p.type !== "date") throw new AccessError(`"${p.name}" is geen datumkolom.`);
      if (x.type === "increment" && p.type !== "number") throw new AccessError(`"${p.name}" is geen getalkolom.`);
      if (x.type === "assign" && p.type !== "person") throw new AccessError(`"${p.name}" is geen persoonskolom.`);
    }
    if ((x.type === "todo" || x.type === "meeting") && x.dateColumn) {
      const p = schema.properties.find((q) => q.id === x.dateColumn);
      if (!p || p.type !== "date") throw new AccessError(`"${p?.name ?? "Deze kolom"}" is geen datumkolom.`);
    }
    if (x.type === "meeting" && !x.to.users.length && !x.to.columns.length && !x.to.creator && !x.to.actor) throw new AccessError("Kies wie de uitnodiging krijgt.");
    if (x.type === "createItem" && x.boardId && x.boardId !== boardId) {
      const target = await getPageAccess(user, x.boardId).catch(() => null);
      if (!target || target.page.kind !== "database" || !can.edit(target.level)) throw new AccessError("Je mag op het gekozen doelbord geen items maken.");
      const ts = dbSchemaSchema.parse(target.page.dbSchema);
      if (x.group && !ts.board) throw new AccessError("Het doelbord heeft geen groepen.");
      if (x.group && ts.board && !ts.properties.find((p) => p.id === ts.board!.groupProperty)?.options?.some((o) => o.id === x.group)) throw new AccessError("Die groep bestaat niet op het doelbord.");
    }
  }
  const t = a.trigger;
  if ("column" in t) {
    const p = schema.properties.find((q) => q.id === t.column)!;
    if (t.type === "dateArrives" && p.type !== "date") throw new AccessError(`"${p.name}" is geen datumkolom.`);
    if (t.type === "personAssigned" && p.type !== "person") throw new AccessError(`"${p.name}" is geen persoonskolom.`);
  }
  const boardLevel = (t.type === "recurring" && !t.perItem) || t.type === "itemDeleted";
  if (boardLevel) {
    const bad = a.actions.find((x) => !BOARD_ACTIONS.has(x.type));
    if (bad) throw new AccessError(`"${describeAction(bad, schema)}" heeft een item nodig. ${t.type === "recurring" ? 'Zet "voor elk item" aan, of kies een melding, e-mail, to-do, webhook of nieuw item.' : "Na verwijderen kan alleen een melding, e-mail, to-do, webhook of nieuw item."}`);
    if (t.type === "recurring" && a.conditions.length) throw new AccessError('Voorwaarden gelden per item; zet "voor elk item" aan om ze te gebruiken.');
  }
  // R55: op subitems. Het bord moet subitems hebben; kolommen moeten bij het juiste niveau horen.
  const sub = a.level === "subitem";
  if (sub && !schema.properties.some((p) => p.type === "relation" && p.subitems)) throw new AccessError("Dit bord heeft geen subitems.");
  if (!sub && (a.conditions.some(onParent) || a.actions.some(onParent))) throw new AccessError("Het hoofditem gebruiken kan alleen bij een automatisering op subitems.");
  if (sub && t.type === "button") throw new AccessError("Een knop staat op items, niet op subitems.");
  if (sub && (t.type === "formSubmitted" || t.type === "subitemsDone")) throw new AccessError(`"${describeTrigger(t, schema)}" gaat over items; kies "Draait op: items".`);
  if (t.type === "subitemsDone" && !schema.properties.some((p) => p.type === "relation" && p.subitems)) throw new AccessError("Dit bord heeft geen subitems.");
  if (t.type === "dependencyDone" && !dependencyProperty(schema, boardId)) throw new AccessError('Dit bord heeft geen kolom "Wacht op". Zet afhankelijkheden aan in de tijdlijn, of voeg die kolom toe.');
  const fits = (level: boolean, column: string) => column === gp.id || column === "title" || schemaForLevel(schema, level).properties.some((p) => p.id === column);
  const name = (column: string) => schema.properties.find((p) => p.id === column)?.name ?? column;
  if ("column" in t && !fits(sub, t.column)) throw new AccessError(`"${name(t.column)}" hoort niet bij de ${sub ? "subitems" : "items"}.`);
  for (const c of a.conditions) {
    const level = sub && !onParent(c);
    if (!fits(level, c.property)) throw new AccessError(`"${name(c.property)}" hoort niet bij ${onParent(c) ? "het hoofditem" : sub ? "de subitems" : "de items"}.`);
  }
  for (const x of a.actions) {
    if ("to" in x) for (const c of x.to.columns) {
      const p = schema.properties.find((q) => q.id === c);
      if (p && p.type !== "person") throw new AccessError(`"${name(c)}" is geen kolom met personen.`);
      if (p && !sub && !fits(false, c)) throw new AccessError(`"${name(c)}" hoort niet bij de items.`);
    }
    if (onParent(x) && !PARENT_ACTIONS.has(x.type)) throw new AccessError(`"${describeAction(x, schema)}" kan niet op het hoofditem.`);
    if (sub && !onParent(x) && (x.type === "moveToGroup" || x.type === "archive")) throw new AccessError("Een subitem zit niet zelf in een groep; verplaats of archiveer het hoofditem.");
    if ((x.type === "todo" || x.type === "meeting") && x.dateColumn && !fits(sub, x.dateColumn)) throw new AccessError(`"${name(x.dateColumn)}" hoort niet bij de ${sub ? "subitems" : "items"}.`);
    if ("column" in x && !fits(sub && !onParent(x), x.column)) throw new AccessError(`"${name(x.column)}" hoort niet bij ${onParent(x) ? "het hoofditem" : sub ? "de subitems" : "de items"}.`);
  }
  for (const x of a.actions) actionSchema.parse(x);
  triggerSchema.parse(t);
}

export async function saveAutomation(user: CurrentUser, boardId: string, raw: unknown, automationId?: string) {
  const { access, schema, perms } = await boardFor(user, boardId);
  if (!can.edit(access.level) || access.page.deletedAt) throw new AccessError("Je mag dit bord niet bewerken, dus ook geen automatiseringen maken.");
  const parsed = automationInput.safeParse(raw);
  if (!parsed.success) throw new AccessError(parsed.error.issues[0]?.message ?? "Deze automatisering is niet compleet.");
  const a = parsed.data;
  await validate(user, boardId, a, schema, perms);
  const values = { name: a.name.trim(), enabled: a.enabled, level: a.level === "subitem" ? "subitem" : null, trigger: a.trigger, conditions: a.conditions, actions: a.actions, createdBy: user.id, updatedAt: new Date(), lastError: null };
  if (automationId) {
    const cur = await db.query.boardAutomations.findFirst({ where: and(eq(boardAutomations.id, automationId), eq(boardAutomations.pageId, boardId)) });
    if (!cur) throw new AccessError("Deze automatisering bestaat niet (meer).");
    if (cur.createdBy !== user.id && !can.manage(access.level)) throw new AccessError("Alleen wie de automatisering maakte, of wie volledige toegang tot het bord heeft, mag hem wijzigen.");
    // Wie hem opslaat, neemt hem over: vanaf nu draait hij met diens rechten.
    await db.update(boardAutomations).set(values).where(eq(boardAutomations.id, automationId));
    return { id: automationId };
  }
  const count = await db.select({ n: sql<number>`count(*)::int` }).from(boardAutomations).where(eq(boardAutomations.pageId, boardId));
  if ((count[0]?.n ?? 0) >= 100) throw new AccessError("Een bord heeft maximaal 100 automatiseringen.");
  const [row] = await db.insert(boardAutomations).values({ pageId: boardId, ...values }).returning({ id: boardAutomations.id });
  return { id: row.id };
}

async function changeable(user: CurrentUser, automationId: string) {
  const r = await db.query.boardAutomations.findFirst({ where: eq(boardAutomations.id, automationId) });
  if (!r) throw new AccessError("Deze automatisering bestaat niet (meer).");
  const access = await getPageAccess(user, r.pageId);
  if (!can.edit(access.level) || (r.createdBy !== user.id && !can.manage(access.level))) {
    throw new AccessError("Alleen wie de automatisering maakte, of wie volledige toegang tot het bord heeft, mag hem wijzigen.");
  }
  return r;
}

export async function setAutomationEnabled(user: CurrentUser, automationId: string, enabled: boolean) {
  const r = await changeable(user, automationId);
  // Aanzetten door iemand anders = overnemen, net als opslaan.
  await db.update(boardAutomations).set({ enabled, ...(enabled ? { createdBy: user.id, updatedAt: new Date() } : {}) }).where(eq(boardAutomations.id, r.id));
}

export async function deleteAutomation(user: CurrentUser, automationId: string) {
  const r = await changeable(user, automationId);
  // Voor Ongedaan maken: de regel zelf, wat het logboek toont, en welke tijdtriggers al afgingen (anders gaan die na het
  // terugzetten nog een keer af).
  const [runs, afgegaan] = await Promise.all([
    db.select().from(automationRuns).where(eq(automationRuns.automationId, r.id)).orderBy(desc(automationRuns.at)).limit(50),
    db.select().from(automationFired).where(eq(automationFired.automationId, r.id)).orderBy(desc(automationFired.at)).limit(5000),
  ]);
  await db.delete(boardAutomations).where(eq(boardAutomations.id, r.id));
  return { bon: maakBon(user, "automatisering", { regel: r, runs, afgegaan }) };
}

/** Een net verwijderde automatisering terug (Ongedaan maken): dezelfde maker, stand, teller en logboek. */
export async function restoreAutomation(user: CurrentUser, wat: unknown) {
  const { regel: ruw, runs, afgegaan } = wat as { regel: unknown; runs: unknown[]; afgegaan: unknown[] };
  const regel = uitBon(boardAutomations, ruw);
  const access = await getPageAccess(user, regel.pageId);
  if (!can.edit(access.level) || (regel.createdBy !== user.id && !can.manage(access.level))) throw new AccessError();
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(boardAutomations).where(eq(boardAutomations.pageId, regel.pageId));
  if ((count?.n ?? 0) >= 100) throw new AccessError("Een bord heeft maximaal 100 automatiseringen.");
  await db.transaction(async (tx) => {
    await tx.insert(boardAutomations).values(regel).onConflictDoNothing();
    if (runs.length) await tx.insert(automationRuns).values(runs.map((x) => uitBon(automationRuns, x))).onConflictDoNothing();
    if (afgegaan.length) await tx.insert(automationFired).values(afgegaan.map((x) => uitBon(automationFired, x))).onConflictDoNothing();
  });
}

/** Logboek van een automatisering: wat hij deed, bij welk item. Alleen items die jij mag zien. */
export async function automationLog(user: CurrentUser, automationId: string) {
  const r = await db.query.boardAutomations.findFirst({ where: eq(boardAutomations.id, automationId) });
  if (!r) throw new AccessError("Deze automatisering bestaat niet (meer).");
  const { schema, perms } = await boardFor(user, r.pageId);
  const a = parseStored(r);
  if (!a || !visibleTo(a, schema, perms)) throw new AccessError();
  const runs = await db
    .select({ id: automationRuns.id, rowId: automationRuns.rowId, status: automationRuns.status, message: automationRuns.message, at: automationRuns.at, title: pages.title, props: pages.props })
    .from(automationRuns)
    .leftJoin(pages, eq(pages.id, automationRuns.rowId))
    .where(eq(automationRuns.automationId, automationId))
    .orderBy(desc(automationRuns.at))
    .limit(50);
  const { canSeeRow } = await import("./board-model");
  return runs.map((x) => {
    const visible = !x.rowId || canSeeRow(schema, perms, x.props as Props | null);
    return { id: x.id, status: x.status, message: visible ? x.message : "(item dat je niet mag zien)", at: x.at.toISOString(), rowId: visible ? x.rowId : null, rowTitle: visible ? x.title : null };
  });
}

/** Een tijdtrigger nu meteen uitproberen, zonder te wachten (alleen voor wie hem mag wijzigen). */
export async function runAutomationNow(user: CurrentUser, automationId: string) {
  const r = await changeable(user, automationId);
  const a = parseStored(r);
  if (!a) throw new AccessError("Deze automatisering klopt niet meer; sla hem opnieuw op.");
  const board = await loadBoard(r.pageId);
  if (!board) throw new AccessError("Dit bord bestaat niet (meer).");
  const people = await peopleMap();
  const t = a.trigger;
  const today = localParts(new Date()).day;
  let rows = (await db
    .select({ id: pages.id, title: pages.title, props: pages.props })
    .from(pages)
    .where(and(eq(pages.parentId, r.pageId), eq(pages.kind, "row"), isNull(pages.deletedAt)))) as { id: string; title: string; props: Props | null }[];
  const archived = archivedRowsOf(board.schema, r.pageId, rows);
  rows = rows.filter((x) => !archived.has(x.id));
  let targets: (string | null)[];
  if (t.type === "recurring" && !t.perItem) targets = [null];
  else if (t.type === "dateArrives") {
    const want = itemDayFor(today, t.offsetDays);
    targets = rows.filter((x) => dayOf((x.props ?? {})[t.column] ?? null) === want).map((x) => x.id);
  } else if (t.type === "recurring") targets = rows.map((x) => x.id);
  else throw new AccessError("Alleen automatiseringen met een tijd kun je zo uitproberen; de rest start vanzelf bij een wijziging.");
  let ran = 0;
  for (const rowId of targets) {
    const row = rows.find((x) => x.id === rowId);
    if (rowId && !(await applies(a, board.schema, { title: row!.title, props: row!.props ?? {} }, r.createdBy, today))) continue;
    const ctx = await contextFor(r, a, r.pageId, board, user, rowId, people);
    if (!ctx) break;
    await execute(ctx);
    ran++;
  }
  return { ran };
}

