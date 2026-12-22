"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight, Sunrise } from "lucide-react";
import { useRouter } from "next/navigation";
import { addDatabaseOption, updateDatabaseRow } from "@/app/actions";
import { cleanValue, columnFits, isSubitemRow, newId, type Color, type DbSchema, type Option, type Props } from "@/lib/db-model";
import { Cell, type People } from "./cells";
import { DbExtProvider } from "./context";
import { announceRowsChanged } from "./useDatabase";
import { unpackRelated, type InitialRelated } from "@/lib/board-transfer";
import { t } from "@/lib/teksten";
import { TYPE_ICONS } from "./property-icons";
import { isEmptyValue, requiredColumns } from "@/lib/required-fields";
import { DeadlinePicker } from "@/components/DeadlinePicker";
import { formatRepeat, noteRepeatProperty, parseRepeat, repeatLabel } from "@/lib/notes-model";
import { Popover } from "./Popover";
import { RepeatMenu } from "./notes-parts";

const SHOW_ALL_KEY = "homebase:item-alle-velden";
const showAllListeners = new Set<() => void>();
const readShowAll = () => typeof localStorage !== "undefined" && localStorage.getItem(SHOW_ALL_KEY) === "1";
function setShowAll(on: boolean) {
  try {
    if (on) localStorage.setItem(SHOW_ALL_KEY, "1");
    else localStorage.removeItem(SHOW_ALL_KEY);
  } catch {}
  showAllListeners.forEach((l) => l());
}
const subscribeShowAll = (l: () => void) => (showAllListeners.add(l), () => void showAllListeners.delete(l));
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const COLORS: Color[] = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"];

/** Eigenschappen bovenaan een rijpagina, zoals in Notion. */
export function RowProperties({
  rowId,
  databaseId,
  schema: initialSchema,
  props: initialProps,
  people,
  editable,
  readOnly = [],
  related: sources,
  time = {},
  canCreateOptions = true,
  collapseEmpty = false,
  dueId,
}: {
  rowId: string;
  databaseId: string;
  schema: DbSchema;
  props: Props;
  people: People;
  editable: boolean;
  /** Bord: kolommen die je ziet maar niet mag aanpassen. */
  readOnly?: string[];
  /** Gekoppelde databases, voor relatievelden. */
  related?: InitialRelated;
  /** Tijdregistratie van deze rij. */
  time?: Record<string, import("@/lib/time-tracking").TimeTotals>;
  /** Nieuwe keuzes maken vanuit een cel (niet in een vergrendelde database zonder volledige toegang). */
  canCreateOptions?: boolean;
  /**
   * Itempaneel (1.60): lege velden achter "Meer velden", zodat je de updates sneller ziet. De deadline en verplichte
   * velden blijven altijd staan. De keuze onthoudt de browser.
   */
  collapseEmpty?: boolean;
  /** Het deadlineveld (bord of notities): krijgt een label en een knop om snel te verzetten. */
  dueId?: string;
}) {
  const router = useRouter();
  const related = useMemo(() => unpackRelated(sources ?? {}), [sources]);
  const [schema, setSchema] = useState(initialSchema);
  const [props, setProps] = useState(initialProps);
  const [error, setError] = useState<string | null>(null);

  const change = (propertyId: string, value: Props[string]) => {
    const p = schema.properties.find((x) => x.id === propertyId);
    if (!p) return;
    setProps((cur) => ({ ...cur, [propertyId]: cleanValue(p, value) }));
    updateDatabaseRow(rowId, { props: { [propertyId]: value } }).then(announceRowsChanged, () => setError(t("item.opslaanFout")));
  };

  const createOption = (propertyId: string, name: string): Option | null => {
    const p = schema.properties.find((x) => x.id === propertyId);
    if (!p) return null;
    const option: Option = {
      id: newId("o"),
      name: name.trim(),
      color: COLORS[(p.options?.length ?? 0) % COLORS.length],
      ...(p.type === "status" ? { group: "todo" as const } : {}),
    };
    const next = { ...schema, properties: schema.properties.map((x) => (x.id === propertyId ? { ...x, options: [...(x.options ?? []), option] } : x)) };
    setSchema(next);
    addDatabaseOption(databaseId, propertyId, option)
      .then(setSchema)
      .catch(() => setError(t("item.keuzeFout")));
    return option;
  };

  const showAll = useSyncExternalStore(subscribeShowAll, readShowAll, () => false);
  // Velden die je in dit paneel net hebt ingevuld (of leeggemaakt) blijven staan tot het paneel dichtgaat.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  if (!schema.properties.length) return null;
  const subitem = isSubitemRow(schema, props);
  const required = new Set(subitem ? [] : requiredColumns(schema).map((c) => c.id));
  const fits = schema.properties.filter((p) => columnFits(p, subitem) && !(p.subitems && !(Array.isArray(props[p.id]) && (props[p.id] as unknown[]).length)));
  const isEmpty = (id: string, type: string) => {
    const v = props[id];
    return type === "checkbox" ? v !== true : isEmptyValue(v);
  };
  const alwaysShown = (id: string) => id === dueId || required.has(id) || touched.has(id);
  const hidden = collapseEmpty ? fits.filter((p) => isEmpty(p.id, p.type) && !alwaysShown(p.id) && !(p.type === "timeTracking" && time[p.id])) : [];
  const hiddenIds = new Set(hidden.map((p) => p.id));
  const shownProps = showAll ? fits : fits.filter((p) => !hiddenIds.has(p.id));
  const dueStart = dueId ? ((props[dueId] as { start?: string } | null)?.start ?? null) : null;
  // Herhalen bij een to-do is een regel (RRULE) in een tekstveld: laat gewone taal zien, met het menu om te kiezen.
  const repeatId = schema.board ? undefined : noteRepeatProperty(schema)?.id;
  const dueEditable = Boolean(dueId && editable && !readOnly.includes(dueId));
  return (
    <DbExtProvider value={{ databaseId, related, time, errors: {}, colorOf: () => null, schemaEditable: false, reload: () => router.refresh() }}>
      <dl className="row-props">
        {shownProps.map((p) => {
          const value = props[p.id];
          const Icon = TYPE_ICONS[p.type];
          const isDue = p.id === dueId;
          const canEdit = editable && !readOnly.includes(p.id);
          const touch = () => setTouched((cur) => (cur.has(p.id) ? cur : new Set(cur).add(p.id)));
          const repeat = p.id === repeatId && (!value || parseRepeat(value)) ? { rule: parseRepeat(value) } : null;
          const repeatText = repeat?.rule ? repeatLabel(repeat.rule, dueStart) : null;
          return (
            <div key={p.id} className={"row-prop" + (isDue ? " is-due" : "") + (required.has(p.id) && isEmpty(p.id, p.type) ? " is-required-missing" : "")}>
              <dt>
                <Icon aria-hidden />
                {p.name}
                {isDue && p.name.trim().toLowerCase() !== "deadline" && <span className="row-prop-tag" title={t("item.deadlineUitleg")}>{t("item.deadlineTag")}</span>}
                {required.has(p.id) && <span className="mb-required-mark" title={t("verplicht.markering")} aria-label={t("verplicht.markering")}>*</span>}
              </dt>
              <dd>
                {repeat ? (
                  canEdit ? (
                    <Popover label={t("mijnWerk.herhalen")} triggerClassName="row-prop-repeat" trigger={repeatText ?? <span className="muted">{t("item.herhaaltNiet")}</span>} width={290}>
                      {(close) => (
                        <RepeatMenu
                          value={repeat.rule}
                          due={dueStart}
                          today={todayKey()}
                          onChange={(next) => {
                            close();
                            touch();
                            change(p.id, next && formatRepeat(next));
                            // Zonder datum begint het herhalen vandaag, zoals in Mijn werk.
                            if (next && dueId && !dueStart) change(dueId, { start: todayKey() });
                          }}
                        />
                      )}
                    </Popover>
                  ) : repeatText
                ) : (
                <Cell
                  rowId={rowId}
                  property={p}
                  value={value ?? null}
                  people={people}
                  editable={canEdit}
                  onChange={(v) => {
                    touch();
                    change(p.id, v);
                  }}
                  onCreateOption={canCreateOptions ? (name) => createOption(p.id, name) : undefined}
                />
                )}
                {isDue && dueEditable && (
                  <DeadlinePicker
                    label={t("verzetten.titel")}
                    triggerClassName="icon-btn row-prop-postpone"
                    trigger={<Sunrise aria-label={t("verzetten.titel")} />}
                    current={dueStart ? dueStart.slice(0, 10) : null}
                    today={todayKey()}
                    onPick={(day) => change(p.id, { ...((value as object | null) ?? {}), start: day + (dueStart && dueStart.length === 16 ? dueStart.slice(10) : "") })}
                  />
                )}
              </dd>
            </div>
          );
        })}
        {hidden.length > 0 && (
          <button type="button" className="row-props-more" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            {showAll ? t("item.minderVelden") : hidden.length === 1 ? t("item.meerVeld") : t("item.meerVelden", { n: hidden.length })}
          </button>
        )}
        {error && <p className="db-error" role="alert">{error}</p>}
      </dl>
    </DbExtProvider>
  );
}
