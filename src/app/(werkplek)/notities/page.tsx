import { notFound } from "next/navigation";
import { AccessError } from "@/lib/access";
import { getDatabase, rowPreviews } from "@/lib/databases";
import { todoDatabaseFor } from "@/lib/notes";
import { notesDatabaseFor } from "@/lib/notes";
import { requireUser } from "@/lib/session";
import { NotesApp } from "@/components/database/NotesApp";

export const metadata = { title: "Notities & taken" };

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Notities als eigen scherm, in de stijl van TickTick: lijsten, notities en de notitie naast elkaar, over de hele
 * hoogte. Standaard je eigen Notities; ?db= opent een andere notitiedatabase (bijvoorbeeld een gedeelde),
 * ?notitie= een bepaalde notitie.
 */
export default async function NotesPage({ searchParams }: { searchParams: Promise<{ db?: string; notitie?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const requested = params.db && UUID.test(params.db) ? params.db : null;
  let databaseId: string;
  try {
    databaseId = await notesDatabaseFor(user, requested);
  } catch (e) {
    if (e instanceof AccessError) notFound();
    throw e;
  }
  // Je eigen notities krijgen je persoonlijke To Do erbij (één scherm voor notities en taken).
  const todoId = requested ? null : await todoDatabaseFor(user);
  const [data, todo] = await Promise.all([getDatabase(user, databaseId), todoId ? getDatabase(user, todoId).catch(() => null) : null]);
  const todoPreviews = todo ? await rowPreviews(todo.rows.map((r) => r.id)) : undefined;
  const selected =
    params.notitie && UUID.test(params.notitie) && [...data.rows, ...(todo?.rows ?? [])].some((r) => r.id === params.notitie) ? params.notitie : null;
  return (
    <article className="notes-page">
      <h1 className="sr-only">{data.title || "Notities"}</h1>
      <NotesApp databaseId={databaseId} initial={data} todo={todo} todoPreviews={todoPreviews} initialSelected={selected} />
    </article>
  );
}
