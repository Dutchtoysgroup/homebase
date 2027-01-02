import { werkplekScherm } from "@/components/werkplek-scherm";
import LoadingScreen from "./LoadingScreen";
import { migrateOldTaskLists } from "@/lib/notes-migrate";
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { NOTES_COOKIE, parseNotesPrefs } from "@/lib/ui-prefs";
import { AccessError, getPageAccessCached } from "@/lib/access";
import { getDatabase, rowPreviews } from "@/lib/databases";
import { labVoor } from "@/lib/labs";
import { noteListProperty, notesViewOf } from "@/lib/db-model";
import { notesItems } from "@/lib/notes-model";
import { notitieLijst, oudeLijstIngang, todoInMijnWerk } from "@/lib/notities-model";
import { listSnapshot } from "@/lib/list-snapshot";
import { packBoard } from "@/lib/board-transfer";
import { nieuwAccount } from "@/lib/nieuw-account";
import { assignedItems, GEEN_GEDEELD, notesDatabaseFor, sharedNotes, todoItemLinks } from "@/lib/notes";
import { personalDatabases } from "@/lib/personal";
import { remindersFor } from "@/lib/reminders";
import { t } from "@/lib/teksten";
import { requireUser } from "@/lib/session";
import { PageOpened } from "@/components/PageOpened";
import { NotesApp } from "@/components/database/NotesApp";

const alleenNotities = (user: Parameters<typeof labVoor>[0]) => labVoor(user, "alleen-notities").catch(() => false);

export async function generateMetadata() {
  return { title: t((await alleenNotities(await requireUser())) ? "notities.naam" : "notities.titel") };
}

const UUID = /^[0-9a-f-]{36}$/i;
const LIST = /^(all|today|week|inbox|pinned|assigned|shared|done|todo|calendar|recent|shared-with-me|shared-by-me|person:[0-9a-f-]{36}|gedeeld:[0-9a-f-]{36}:[A-Za-z0-9_-]{1,40}|(list|folder|label):[A-Za-z0-9_-]{1,40})$/;

/**
 * Notities & taken: je ene plek voor notities en taken, in de stijl van TickTick. Standaard je eigen Notities, met
 * (bij oudere werkplekken) je To Do en Kalender en taken als lijsten, en taken van borden en gedeelde databases waar
 * je bij staat (instelling, standaard aan). ?db= opent een andere notitiedatabase, ?notitie= een item, ?lijst= een lijst.
 *
 * Met de Labs-flag `alleen-notities` staan hier alleen notities (en wat collega's met je delen); een link naar een to-do
 * of takenlijst gaat door naar Mijn werk (src/lib/notities-model.ts).
 */
export default function NotesPage({ searchParams }: { searchParams: Promise<{ db?: string; notitie?: string; lijst?: string }> }) {
  return werkplekScherm(inhoud(searchParams), <LoadingScreen />);
}

async function inhoud(searchParams: Promise<{ db?: string; notitie?: string; lijst?: string }>) {
  const user = await requireUser();
  const params = await searchParams;
  const flag = await alleenNotities(user);
  let requested = params.db && UUID.test(params.db) ? params.db : null;
  // Een link met het id van je eigen Notities is gewoon je eigen scherm.
  if (flag && requested && (await personalDatabases(user))?.notes === requested) requested = null;
  // Oude To Do en Kalender en taken worden eenmalig lijsten in je Notities (V7).
  if (!requested) await migrateOldTaskLists(user);
  const gevonden = requested ? null : await personalDatabases(user);
  const nieuw = flag && !requested;
  // Alleen notities: de oude To Do, Kalender en taken en taken van borden horen dan bij Mijn werk.
  const personal = gevonden && nieuw ? { ...gevonden, todo: null, calendar: null, showAssigned: false } : gevonden;
  let databaseId: string;
  try {
    databaseId = requested ? await notesDatabaseFor(user, requested) : (personal?.notes ?? (await notesDatabaseFor(user, null)));
  } catch (e) {
    if (e instanceof AccessError) notFound();
    throw e;
  }
  const [data, todo, calendar, assigned, shared, itemLinks, reminders, jar] = await Promise.all([
    getDatabase(user, databaseId, { omitSelfRelated: true }),
    personal?.todo ? getDatabase(user, personal.todo, { includePreviews: true, omitSelfRelated: true }).catch(() => null) : null,
    personal?.calendar ? getDatabase(user, personal.calendar, { includePreviews: true, omitSelfRelated: true }).catch(() => null) : null,
    personal?.showAssigned ? assignedItems(user, personal).catch(() => []) : [],
    // Gedeelde notities (slimme lijst Gedeeld): alleen bij je eigen Notities.
    gevonden ? sharedNotes(user, gevonden).catch(() => GEEN_GEDEELD) : GEEN_GEDEELD,
    // To-do's bij een item (1.50): alleen bij je eigen Notities.
    personal ? todoItemLinks(user).catch(() => ({})) : {},
    remindersFor(user.id).then((byId) => ({ byId, loadedAt: Date.now() }), () => undefined),
    cookies(),
  ]);
  if (nieuw) {
    const vraag = params.notitie && UUID.test(params.notitie) ? params.notitie : null;
    const view = notesViewOf(data.schema);
    const rij = data.rows.filter((r) => r.id === vraag);
    const hier = notesItems(data.schema, view, rij)[0]?.kind === "note" || shared.items.some((i) => i.id === vraag);
    // Links uit mails, meldingen en Focus: een to-do opent in het itempaneel van Mijn werk.
    if (vraag && !hier && (rij.length || (await getPageAccessCached(user, vraag).then((a) => a.page.kind === "row" && !a.page.deletedAt, () => false)))) redirect(todoInMijnWerk(vraag));
    const elders = vraag && hier ? null : oudeLijstIngang(params.lijst, noteListProperty(data.schema, view)?.options ?? []);
    if (elders) redirect(elders);
  }
  const prefs = parseNotesPrefs(jar.get(NOTES_COOKIE)?.value, databaseId);
  // Een nieuw account begint in Postvak In (besluit 40); daarna onthoudt het scherm de lijst die je koos.
  const lijst = params.lijst && LIST.test(params.lijst) ? (nieuw ? notitieLijst(params.lijst) : params.lijst)
    : !nieuw && personal && !prefs && !params.notitie && (await nieuwAccount(user.id)) ? "inbox" : null;
  // Klaargezet en nu voor het eerst open: vanaf hier telt Notities mee bij Recent.
  const eersteKeer = personal ? (await nieuwAccount(user.id))?.paginas.includes(databaseId) : false;
  const externalIds = [...assigned, ...shared.items].map((r) => r.id);
  const extraPreviews = {
    ...(todo?.previews ?? {}),
    ...(calendar?.previews ?? {}),
    ...(externalIds.length ? await rowPreviews(externalIds) : {}),
  };
  const all = [...data.rows, ...(todo?.rows ?? []), ...(calendar?.rows ?? []), ...assigned, ...shared.items];
  const selected = params.notitie && UUID.test(params.notitie) && all.some((r) => r.id === params.notitie) ? params.notitie : null;
  return (
    <article className="notes-page">
      <h1 className="sr-only">{t(nieuw ? "notities.naam" : "notities.titel")}</h1>
      {eersteKeer && <PageOpened pageId={databaseId} />}
      <NotesApp
        // Een link naar een lijst (?lijst=) terwijl Notities al open staat, opent die lijst ook echt.
        key={`${databaseId}:${params.lijst ?? ""}`}
        databaseId={databaseId}
        initial={packBoard(data)}
        todo={todo && packBoard(todo)}
        calendar={calendar && packBoard(calendar)}
        extraPreviews={extraPreviews}
        assigned={listSnapshot(assigned)}
        shared={shared}
        showAssigned={Boolean(personal?.showAssigned)}
        personal={!requested}
        alleenNotities={nieuw}
        itemLinks={itemLinks}
        initialReminders={reminders}
        initialSelected={selected}
        initialList={lijst}
        initialPrefs={prefs}
      />
    </article>
  );
}
