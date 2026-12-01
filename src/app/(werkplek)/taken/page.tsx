import { redirect } from "next/navigation";

/**
 * Mijn taken is sinds 1.28 opgegaan in Notities & taken (één plek voor je notities en taken, met Vandaag, Volgende
 * 7 dagen en Toegewezen aan mij). Oude links en bladwijzers komen daar uit, op Vandaag.
 */
export default function TasksPage() {
  redirect("/notities?lijst=today");
}
