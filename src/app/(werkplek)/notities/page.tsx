import { migrateOldTaskLists } from "@/lib/notes-migrate";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { NOTES_COOKIE, parseNotesPrefs } from "@/lib/ui-prefs";
import { AccessError } from "@/lib/access";
import { getDatabase, rowPreviews } from "@/lib/databases";
import { listSnapshot } from "@/lib/list-snapshot";
import { packBoard } from "@/lib/board-transfer";
import { nieuwAccount } from "@/lib/nieuw-account";
import { assignedItems, notesDatabaseFor, sharedNotes, todoItemLinks } from "@/lib/notes";
import { personalDatabases } from "@/lib/personal";
import { remindersFor } from "@/lib/reminders";
import { t } from "@/lib/teksten";
import { requireUser } from "@/lib/session";
import { NotesApp } from "@/components/database/NotesApp";

export const metadata = { title: t("notities.titel") };

const UUID = /^[0-9a-f-]{36}$/i;
const LIST = /^(all|today|week|inbox|pinned|assigned|shared|done|todo|calendar|(list|folder|label):[A-Za-z0-9_-]{1,40})$/;

/**
 * Notities & taken: je ene plek voor notities en taken, in de stijl van TickTick. Standaard je eigen Notities, met
 * (bij oudere werkplekken) je To Do en Kalender en taken als lijsten, en taken van borden en gedeelde databases waar
 * je bij staat (instelling, standaard aan). ?db= opent een andere notitiedatabase, ?notitie= een item, ?lijst= een lijst.
 */
export default async function NotesPage({ searchParams }: { searchParams: Promise<{ db?: string; notitie?: string; lijst?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const requested = params.db && UUID.test(params.db) ? params.db : null;
  // Oude To Do en Kalender en taken worden eenmalig lijsten in je Notities (V7).
  if (!requested) await migrateOldTaskLists(user);
  const personal = requested ? null : await personalDatabases(user);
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
    personal ? sharedNotes(user, personal).catch(() => ({ items: [], mine: {} })) : { items: [], mine: {} },
    // To-do's bij een item (1.50): alleen bij je eigen Notities.
    personal ? todoItemLinks(user).catch(() => ({})) : {},
    remindersFor(user.id).then((byId) => ({ byId, loadedAt: Date.now() }), () => undefined),
    cookies(),
  ]);
  const prefs = parseNotesPrefs(jar.get(NOTES_COOKIE)?.value, databaseId);
  // Een nieuw account begint in Postvak In (besluit 40); daarna onthoudt het scherm de lijst die je koos.
  const lijst = params.lijst && LIST.test(params.lijst) ? params.lijst : personal && !prefs && !params.notitie && (await nieuwAccount(user.id)) ? "inbox" : null;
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
      <h1 className="sr-only">{t("notities.titel")}</h1>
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
        itemLinks={itemLinks}
        initialReminders={reminders}
        initialSelected={selected}
        initialList={lijst}
        initialPrefs={prefs}
      />
    </article>
  );
}
