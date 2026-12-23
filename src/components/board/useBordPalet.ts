"use client";

import { undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import { showToast } from "@/components/Toast";
import { useSchermActies } from "@/components/SchermActies";
import { invoerKolommen } from "@/lib/bord-invoer";
import { columnFits, type DbSchema, type Option, type Property, type PropValue, type Row } from "@/lib/db-model";
import type { Persoon } from "@/lib/invoer-model";
import { t } from "@/lib/teksten";
import { archiveerRijen } from "./archiveer-rijen";

/**
 * Dit bord in Ctrl+K (BO-10): de groepen voor een nieuw item, en wat je met de aangevinkte items, het open item of de
 * regel van de gekozen cel kunt doen. Elke actie is één stap: terug met de melding of Ctrl+Z, zoals in de bulkbalk.
 */
export function useBordPalet({ aan, databaseId, naam, api, schema, roCols, roGroups, groupProp, groepen, gekozen, isSubitem, haalPersonen, personen, toonPersoon, wis }: {
  /** Alleen een zelfstandig bord, geen bord als blok op een pagina. */
  aan: boolean;
  databaseId: string;
  naam: string;
  api: DatabaseApi;
  schema: DbSchema | undefined;
  roCols: ReadonlySet<string>;
  roGroups: ReadonlySet<string>;
  groupProp: Property | undefined;
  /** De groepen die op het bord staan (zonder archief). */
  groepen: Option[];
  /** De aangevinkte items. */
  gekozen: Row[];
  isSubitem: ReadonlySet<string>;
  haalPersonen: () => Promise<Persoon[]>;
  personen: Persoon[];
  toonPersoon: (id: string) => void;
  wis: () => void;
}) {
  useSchermActies((focus) => {
    const data = api.data;
    if (!data || !schema || !groupProp) return null;
    const open = new URLSearchParams(window.location.search).get("item");
    const mag = groepen.filter((g) => !roGroups.has(g.id)).map((g) => ({ id: g.id, naam: g.name, kleur: g.color }));
    const bord = { id: databaseId, naam, groepen: data.canEdit ? mag : [], personen, toonPersoon };
    const bijId = (id?: string | null) => (id ? data.rows.filter((r) => r.id === id) : []);
    const rijen = gekozen.length ? gekozen : open ? bijId(open) : bijId(focus?.closest<HTMLElement>("tr[data-item]")?.dataset.item);
    if (!rijen.length || !data.canEdit || rijen.some((r) => roGroups.has(String(r.props[groupProp.id] ?? "")))) return { bord, doel: null };

    const n = rijen.length;
    // Een subitem heeft zijn eigen kolommen; gemengd met items kan alleen wat voor items geldt.
    const sub = rijen.every((r) => isSubitem.has(r.id));
    const vrij = (p: Property) => columnFits(p, sub) && !roCols.has(p.id);
    const status = schema.properties.find((p) => p.type === "status" && p.id !== groupProp.id && vrij(p));
    const kolommen = invoerKolommen(schema, roCols);
    const dag = sub ? schema.properties.find((p) => p.type === "date" && vrij(p)) : kolommen.dag;
    const persoon = sub ? schema.properties.find((p) => p.type === "person" && vrij(p)) : kolommen.persoon;
    const zet = (prop: Property, waarde: (r: Row) => PropValue, tekst: string) => {
      const { stepId } = api.batch(n > 1 ? t("ongedaanBord.bulk", { n }) : t("palet.actie.terug", { wat: prop.name }), () => {
        for (const r of rijen) void api.updateRow(r.id, { props: { [prop.id]: waarde(r) } });
      });
      showToast(tekst, { action: { label: t("ongedaan"), run: () => undoStep(api, stepId) } });
    };
    const klaar = (wat: string, waarde: string) => t(n > 1 ? "palet.actie.klaarMeer" : "palet.actie.klaar", { wat, waarde: waarde || t("palet.actie.geen"), n });
    const opNaam = (p: Property, id: string | null) => p.options?.find((o) => o.id === id)?.name ?? "";
    return {
      bord,
      doel: {
        titel: n === 1 ? rijen[0]!.title || t("item.naamloos") : null,
        n,
        ...(status ? { status: { keuzes: (status.options ?? []).map((o) => ({ id: o.id, naam: o.name, kleur: o.color })), zet: (id: string | null) => zet(status, () => id, klaar(status.name, opNaam(status, id))) } } : {}),
        ...(dag ? { deadline: { zet: (d: string | null, tekst: string) => zet(dag, (r) => {
          if (!d) return null;
          // Een tijd die er al stond, blijft staan; een periode wordt deze dag.
          const oud = (r.props[dag.id] as { start?: string } | null)?.start;
          return { start: d + (oud?.length === 16 ? oud.slice(10) : "") };
        }, klaar(dag.name, tekst)) } } : {}),
        ...(persoon ? { personen: { haal: haalPersonen, zet: (ids: string[], tekst: string) => zet(persoon, () => ids, klaar(persoon.name, tekst)) } } : {}),
        ...(sub ? {} : { groepen: { keuzes: mag, zet: (id: string) => zet(groupProp, () => id, t(n > 1 ? "bulk.verplaatst" : "palet.actie.verplaatst", { n, groep: mag.find((g) => g.id === id)?.naam ?? "" })) } }),
        ...(sub ? {} : { archiveer: () => archiveerRijen(api, rijen, wis) }),
      },
    };
  }, aan);
}
