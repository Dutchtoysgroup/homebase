import { mijnDagAction } from "@/app/actions";
import { showToast } from "@/components/Toast";
import { offerUndo } from "@/components/UndoLayer";
import type { NoteItem } from "@/lib/notes-model";
import { t } from "@/lib/teksten";

/** Een to-do uit Notities op Mijn dag zetten: de deadline verandert niet, en met Ongedaan maken is hij er weer af. */
export async function opMijnDag(i: Pick<NoteItem, "id" | "title">, today: string) {
  const titel = i.title || t("item.naamloos");
  const r = await mijnDagAction(i.id, true, today).catch(() => null);
  if (!r?.ok) return void showToast(r?.error ?? t("mijnDag.nietGelukt"), { error: true });
  if (r.al) return void showToast(t("mijnDag.stondAl", { titel }));
  offerUndo(t("mijnDag.gezet", { titel }), {
    label: t("ongedaan.mijnDagGezet", { titel }),
    scope: "mijn-werk",
    run: async () => {
      const weg = await mijnDagAction(i.id, false, today);
      if (!weg.ok) throw new Error(weg.error);
      return { restored: 1, skipped: 0, reload: true };
    },
  });
}
