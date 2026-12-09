import { redirect } from "next/navigation";

/** Overzicht ging in 1.53 op in Mijn werk (V4). Oude links, bladwijzers en oudere desktop-apps komen daar uit. */
export default function OverviewPage() {
  redirect("/mijn-werk");
}
