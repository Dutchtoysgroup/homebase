import { redirect } from "next/navigation";
import { labVoor } from "@/lib/labs";
import { requireUser } from "@/lib/session";

/**
 * Mijn taken is sinds 1.28 opgegaan in Notities & taken (één plek voor je notities en taken, met Vandaag, Volgende
 * 7 dagen en Toegewezen aan mij). Oude links en bladwijzers komen daar uit, op Vandaag. Met de
 * Labs-flag alleen-notities staan je to-do's in Mijn werk.
 */
export default async function TasksPage() {
  const nieuw = await labVoor(await requireUser(), "alleen-notities").catch(() => false);
  redirect(nieuw ? "/mijn-werk" : "/notities?lijst=today");
}
