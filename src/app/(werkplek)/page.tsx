import { redirect } from "next/navigation";

/**
 * Startpunt (1.50): Overzicht, je dag in één oogopslag, bovenaan in de zijbalk. Daarvoor was dat Mijn werk (R17); dat
 * staat er direct onder. Het logo, inloggen en het openen van de desktop-app komen allemaal hier uit.
 */
export default function Home() {
  redirect("/overzicht");
}
