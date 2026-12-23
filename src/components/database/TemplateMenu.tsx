"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutTemplate, Pencil, Star, Trash2 } from "lucide-react";
import { createFromTemplateAction, deleteTemplateAction, updateTemplateAction } from "@/app/actions";
import type { DbSchema, Props } from "@/lib/db-model";
import { showToast } from "@/components/Toast";
import { opslaan } from "@/components/opslaan";
import { VraagVelden } from "@/components/VraagVelden";
import { haalWeg } from "@/components/weghalen";
import { t } from "@/lib/teksten";
import { Popover } from "./Popover";

type Sjabloon = NonNullable<DbSchema["templates"]>[number];

/**
 * "Uit sjabloon": een nieuwe rij met de velden en tekst van een sjabloon, en daarna meteen open. Een sjabloon maak je
 * op de pagina van een rij met "Als sjabloon bewaren". Het standaardsjabloon (ster) gebruikt de app voor elke nieuwe rij.
 */
export function TemplateMenu({
  databaseId,
  schema,
  canEdit,
  schemaEditable,
  extra = {},
  onChanged,
  inline = false,
}: {
  databaseId: string;
  schema: DbSchema;
  canEdit: boolean;
  schemaEditable: boolean;
  /** Waarden voor de nieuwe rij (een bord geeft de eerste groep mee). */
  extra?: Props;
  onChanged: () => void;
  /** Zonder eigen knop: de sjablonen staan direct in een menu dat al open is (het pijltje bij Nieuw item). */
  inline?: boolean;
}) {
  const router = useRouter();
  // Het aangeklikte sjabloon: de nieuwe pagina laadt nog.
  const [opent, setOpent] = useState<string | null>(null);
  const [hernoem, setHernoem] = useState<string | null>(null);
  // Wat je net wijzigde, tot het bord de nieuwe versie heeft.
  const [lokaal, setLokaal] = useState<Sjabloon[] | null>(null);
  useEffect(() => setLokaal(null), [schema.templates]);
  const templates = lokaal ?? schema.templates ?? [];
  if (!canEdit) return null;

  const wijzig = (nieuw: Sjabloon[], send: () => ReturnType<typeof updateTemplateAction>) =>
    opslaan({ key: `sjablonen:${databaseId}`, apply: () => setLokaal(nieuw), send, failure: (r) => !r.ok && r.error, commit: onChanged, revert: () => setLokaal(null) });

  const body = (close: () => void) => (
        <>
          {templates.length === 0 && (
            <p className="muted pop-note" style={{ margin: 6 }}>
              Nog geen sjablonen. Open een rij en kies onderaan <b>Als sjabloon bewaren</b>: zijn velden en tekst worden dan het begin van elke nieuwe rij.
            </p>
          )}
          {templates.map((s) => hernoem === s.id ? (
            <VraagVelden
              key={s.id}
              velden={[
                { naam: "name", label: t("sjabloon.naam"), begin: s.name, max: 100 },
                { naam: "title", label: t("sjabloon.titel"), begin: s.title ?? "", leegMag: true, max: 300 },
              ]}
              knop={t("sjabloon.bewaar")}
              onKlaar={async ({ name, title }) => {
                const r = await updateTemplateAction(databaseId, s.id, { name, title }).catch(() => ({ ok: false as const, error: t("opslaan.nietOpgeslagen") }));
                if (!r.ok) return r.error;
                setLokaal(templates.map((x) => (x.id === s.id ? { ...x, name: name!, title: title! } : x)));
                setHernoem(null);
                onChanged();
              }}
            />
          ) : (
            <div key={s.id} className="tpl-row">
              <button
                type="button"
                className={"menu-item" + (opent === s.id ? " is-pending" : "")}
                aria-busy={opent === s.id || undefined}
                onClick={async () => {
                  if (opent) return;
                  setOpent(s.id);
                  const r = await createFromTemplateAction(databaseId, s.id, extra).catch(() => ({ ok: false as const, error: t("opslaan.nietOpgeslagen") }));
                  setOpent(null);
                  if (!r.ok) return showToast(r.error, { error: true });
                  close();
                  router.push(`/p/${r.id}`);
                }}
              >
                <LayoutTemplate aria-hidden /> {s.name}
                {s.default && <span className="muted"> · standaard</span>}
              </button>
              {schemaEditable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={Boolean(s.default)}
                  aria-label={s.default ? `${s.name} is het standaardsjabloon; klik om dat uit te zetten` : `${s.name} als standaardsjabloon gebruiken`}
                  title={s.default ? "Standaardsjabloon (klik om uit te zetten)" : "Gebruik dit sjabloon voor elk nieuw item"}
                  onClick={() => {
                    const aan = !s.default;
                    void wijzig(templates.map((x) => ({ ...x, default: x.id === s.id && aan })), () => updateTemplateAction(databaseId, s.id, { isDefault: aan }));
                    showToast(aan ? t("sjabloon.isStandaard", { naam: s.name }) : t("sjabloon.geenStandaard"));
                  }}
                >
                  <Star aria-hidden fill={s.default ? "currentColor" : "none"} />
                </button>
              )}
              {schemaEditable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Sjabloon ${s.name} hernoemen`}
                  title="Naam en titel voor nieuwe items"
                  onClick={() => setHernoem(s.id)}
                >
                  <Pencil aria-hidden />
                </button>
              )}
              {schemaEditable && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Sjabloon ${s.name} verwijderen`}
                  onClick={() => void haalWeg({
                    apply: () => setLokaal(templates.filter((x) => x.id !== s.id)),
                    revert: () => setLokaal(null),
                    haal: () => deleteTemplateAction(databaseId, s.id),
                    weg: t("ongedaan2.sjabloon.weg", { naam: s.name }),
                    terug: t("ongedaan2.sjabloon.terug", { naam: s.name }),
                    scope: `db:${databaseId}`,
                    after: onChanged,
                  }).then((ok) => ok && onChanged())}
                >
                  <Trash2 aria-hidden />
                </button>
              )}
            </div>
          ))}
        </>
  );
  if (inline)
    return (
      <>
        <p className="menu-heading">Sjablonen</p>
        {body(() => {})}
      </>
    );
  return (
    <Popover label="Nieuw uit sjabloon" trigger={<><LayoutTemplate aria-hidden /> Sjablonen{templates.length ? ` (${templates.length})` : ""}</>} triggerClassName="btn ghost small" width={280}>
      {(close) => <div className="menu">{body(close)}</div>}
    </Popover>
  );
}
