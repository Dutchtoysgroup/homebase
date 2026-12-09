import { redirect } from "next/navigation";

/**
 * Startpunt: Mijn werk (V4, 1.53), het enige startscherm, bovenaan in de zijbalk. Het logo, inloggen en het openen
 * van de desktop-app komen allemaal hier uit.
 */
export default function Home() {
  redirect("/mijn-werk");
}
