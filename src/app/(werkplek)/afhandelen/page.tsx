import { redirect } from "next/navigation";
import { z } from "zod";
import { EvenAfhandelen } from "@/components/EvenAfhandelen";
import { LabsLabel } from "@/components/Labs";
import { haalStapel, haalStapelVoor, type Stapel } from "@/lib/afhandelen";
import { localParts } from "@/lib/automation-model";
import { labVoor } from "@/lib/labs";
import { requireUser } from "@/lib/session";
import { t } from "@/lib/teksten";

export const metadata = { title: "Even afhandelen" };

/** Even afhandelen (Labs, `mobiel-duim`; MOB-13): één kaart tegelijk met wat op jou wacht. `?kaart=` komt van een pushmelding. */
export default async function AfhandelenPage({ searchParams }: { searchParams: Promise<{ kaart?: string }> }) {
  const user = await requireUser();
  if (!(await labVoor(user, "mobiel-duim").catch(() => false))) redirect("/inbox");
  const kaart = z.uuid().safeParse((await searchParams).kaart);
  const stapel: Stapel & { naar?: string } = kaart.success ? await haalStapelVoor(user, kaart.data) : await haalStapel(user);
  if (stapel.naar) redirect(stapel.naar);
  return (
    <article className="page page-plain afh">
      <h1 className="afh-titel">{t("afhandelen.titel")} <LabsLabel flag="mobiel-duim" /></h1>
      <EvenAfhandelen initial={{ kaarten: stapel.kaarten, meer: stapel.meer }} today={localParts(new Date()).day} />
    </article>
  );
}
