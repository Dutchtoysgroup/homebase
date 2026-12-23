"use client";

import Link from "next/link";
import { ItemLink } from "@/components/ItemPanel";
import { useEffect, useMemo, useState } from "react";
import { BatteryMedium, CalendarClock, ListTodo, MessageSquare, Settings2, Users, X } from "lucide-react";
import { getRelationTargets, recentBoardUpdatesAction } from "@/app/actions";
import { useLab } from "@/components/Labs";
import { useBijnaInBeeld } from "./BordVenster";
import { loadBlockDatabase, type BlockSource } from "./board-sources";
import { t } from "@/lib/teksten";
import { isTeLaat, vandaagNl } from "@/lib/te-laat";
import { chartBoards, filterPageRows, pageFilterActive } from "@/lib/page-filter";
import { ME, MAX_WORK_BOARDS, WORK_KINDS, battery, deadlinesThisWeek, personWork, resolvePeople, workItems, workload, type WorkItem, type WorkKind, type WorkSource } from "@/lib/work-blocks";
import type { BoardUpdate } from "@/lib/work";
import type { WorkProps } from "./schema";
import { pageFilterStore, usePageFilter } from "./page-filter-store";
import { editorUser } from "./DatabaseBlock";

/**
 * Werkblok voor dashboardpagina's (plan 4.8 punt 3). Rekent over de borden die je kiest, met jouw rechten; ververst
 * elke minuut. De gedeelde filters bovenaan de pagina gelden ook hier.
 */

type Targets = { id: string; title: string; spaceName: string }[];

const kindOf = (k: string): WorkKind => ((WORK_KINDS as readonly string[]).includes(k) ? (k as WorkKind) : "deadlines");
const ICONS: Record<WorkKind, typeof ListTodo> = { person: ListTodo, workload: Users, battery: BatteryMedium, deadlines: CalendarClock, updates: MessageSquare };
const SECTION_LIMIT = 8;
/** Te doen in de batterij: licht grijs, zodat klaar en bezig opvallen. */
const TODO_FILL = "color-mix(in oklch, var(--c-gray-fg) 40%, transparent)";

const parseList = (raw: string): string[] => {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

const dateLabel = (day: string, today: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  const label = d.toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
  return day === today ? t("werkblok.vandaag") : label;
};

const ago = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return t("werkblok.netNu");
  if (min < 60) return t("werkblok.minutenGeleden", { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t("werkblok.urenGeleden", { n: h });
  return new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
};

function Settings({ props, update, targets, people }: { props: WorkProps; update: (p: Partial<WorkProps>) => void; targets: Targets | null; people: Record<string, string> }) {
  const kind = kindOf(props.kind);
  const boards = chartBoards(props.boards);
  const who = parseList(props.people);
  const titleOf = (id: string) => targets?.find((x) => x.id === id)?.title ?? "…";
  const nameOf = (id: string) => (id === ME ? t("werkblok.ik") : (people[id] ?? "…"));
  return (
    <div className="chart-settings" onKeyDown={(e) => e.stopPropagation()}>
      <label>
        {t("werkblok.soort")}
        <select value={kind} onChange={(e) => update({ kind: e.target.value })}>
          {WORK_KINDS.map((k) => <option key={k} value={k}>{t(`werkblok.soort.${k}`)}</option>)}
        </select>
      </label>
      <label>
        {t("grafiek.naam")}
        <input defaultValue={props.title} placeholder={t(`werkblok.soort.${kind}`)} maxLength={100} onBlur={(e) => e.target.value !== props.title && update({ title: e.target.value })} />
      </label>
      {kind === "deadlines" && (
        <label className="row-check">
          <input type="checkbox" checked={props.overdue !== false} onChange={(e) => update({ overdue: e.target.checked })} /> {t("werkblok.ookTeLaat")}
        </label>
      )}
      {kind === "updates" && (
        <label>
          {t("werkblok.aantal")}
          <select value={Number(props.limit) || 10} onChange={(e) => update({ limit: Number(e.target.value) })}>
            {[5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
      <div className="chart-boards">
        <span className="chart-boards-label">{t("werkblok.borden")}</span>
        {boards.map((id) => (
          <span key={id} className="chart-board-chip">
            {titleOf(id)}
            <button type="button" aria-label={t("grafiek.weghalen", { naam: titleOf(id) })} onClick={() => update({ boards: JSON.stringify(boards.filter((x) => x !== id)) })}>
              <X aria-hidden />
            </button>
          </span>
        ))}
        {boards.length < MAX_WORK_BOARDS && (
          <select aria-label={t("grafiek.bordErbij")} value="" onChange={(e) => e.target.value && update({ boards: JSON.stringify([...boards, e.target.value]) })}>
            <option value="">{t("grafiek.bordErbij")}</option>
            {(targets ?? []).filter((x) => !boards.includes(x.id)).map((x) => (
              <option key={x.id} value={x.id}>{x.title} · {x.spaceName}</option>
            ))}
          </select>
        )}
      </div>
      {(kind === "person" || kind === "workload") && (
        <div className="chart-boards">
          <span className="chart-boards-label">{t("werkblok.personen")}</span>
          {who.map((id) => (
            <span key={id} className="chart-board-chip">
              {nameOf(id)}
              <button type="button" aria-label={t("grafiek.weghalen", { naam: nameOf(id) })} onClick={() => update({ people: JSON.stringify(who.filter((x) => x !== id)) })}>
                <X aria-hidden />
              </button>
            </span>
          ))}
          <select aria-label={t("werkblok.persoonErbij")} value="" onChange={(e) => e.target.value && update({ people: JSON.stringify([...who, e.target.value]) })}>
            <option value="">{t("werkblok.persoonErbij")}</option>
            {!who.includes(ME) && <option value={ME}>{t("werkblok.ik")}</option>}
            {Object.entries(people)
              .filter(([id]) => !who.includes(id))
              .sort((a, b) => a[1].localeCompare(b[1], "nl"))
              .map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
          </select>
          <span className="muted chart-boards-help">{kind === "workload" ? t("werkblok.personenUitlegWorkload") : t("werkblok.personenUitleg")}</span>
        </div>
      )}
    </div>
  );
}

function ItemLine({ item, today, people }: { item: WorkItem; today: string; people?: Record<string, string> }) {
  return (
    <li className="work-item">
      <ItemLink id={item.rowId} className="work-item-title">
        {item.parentTitle && <span className="muted">{item.parentTitle} › </span>}
        {item.title}
      </ItemLink>
      <span className="work-item-meta">
        {item.status && (
          <span className="work-status" style={{ background: `var(--c-${item.status.color}-bg)`, color: `var(--c-${item.status.color}-fg)` }}>
            {item.status.label}
          </span>
        )}
        {people && item.people.length > 0 && <span className="muted">{item.people.map((p) => people[p] ?? "?").join(", ")}</span>}
        <span className="muted">{item.boardTitle}</span>
        {item.due && <span className={"work-due" + (isTeLaat(item.due, today) ? " late" : "")}>{dateLabel(item.due, today)}</span>}
      </span>
    </li>
  );
}

function Section({ label, items, today, people, late }: { label: string; items: WorkItem[]; today: string; people?: Record<string, string>; late?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SECTION_LIMIT);
  return (
    <section className="work-section">
      <h4 className={late ? "late" : undefined}>
        {label} <span className="muted">{items.length}</span>
      </h4>
      <ul className="work-list">
        {shown.map((i) => <ItemLine key={i.rowId} item={i} today={today} people={people} />)}
      </ul>
      {items.length > shown.length && (
        <button type="button" className="link-btn work-more" onClick={() => setAll(true)}>
          {t("werkblok.meer", { n: items.length - shown.length })}
        </button>
      )}
    </section>
  );
}

export function WorkBlockView({ props, update, editable }: { props: WorkProps; update: (p: Partial<WorkProps>) => void; editable: boolean }) {
  const me = editorUser.id;
  const kind = kindOf(props.kind);
  const ids = useMemo(() => chartBoards(props.boards).slice(0, MAX_WORK_BOARDS), [props.boards]);
  const idsKey = ids.join(",");
  const limit = Number(props.limit) || 10;
  const [data, setData] = useState<(BlockSource | null)[]>([]);
  const [updates, setUpdates] = useState<BoardUpdate[] | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [setup, setSetup] = useState(ids.length === 0);
  const [today, setToday] = useState(() => vandaagNl());

  // Labs (bord-venster): de borden pas ophalen als het blok bijna in beeld is, net als bij een bord en een kalender.
  const { ref: inBeeld, zichtbaar } = useBijnaInBeeld(useLab("bord-venster"));
  useEffect(() => {
    if (!idsKey) return setData([]);
    if (!zichtbaar) return;
    let stale = false;
    const list = idsKey.split(",");
    const load = async () => {
      if (kind === "updates") {
        const got = await recentBoardUpdatesAction(list, limit).catch(() => []);
        if (!stale) setUpdates(got);
      } else {
        const got = await Promise.all(list.map((id) => loadBlockDatabase(id).catch(() => null)));
        if (!stale) setData(got);
      }
      if (!stale) setToday(vandaagNl());
    };
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [idsKey, kind, limit, zichtbaar]);

  useEffect(() => {
    if (setup && editable && !targets) getRelationTargets().then(setTargets, () => setTargets([]));
  }, [setup, editable, targets]);

  const pageFilter = usePageFilter();
  useEffect(() => {
    for (const d of data) if (d) pageFilterStore.report({ id: d.id, title: d.title, people: d.people });
  }, [data]);

  const people = useMemo(() => Object.assign({}, ...data.map((d) => d?.names)) as Record<string, string>, [data]);
  const sources = useMemo<WorkSource[]>(
    () =>
      data
        .filter((d): d is BlockSource => Boolean(d))
        .map((d) => {
          return { id: d.id, title: d.title, schema: d.schema, rows: filterPageRows(d.rows, d.schema, d.id, pageFilter) };
        }),
    [data, pageFilter],
  );
  const items = useMemo(() => workItems(sources), [sources]);
  const who = useMemo(() => resolvePeople(parseList(props.people), me ?? ""), [props.people, me]);
  const failed = kind !== "updates" && data.length > 0 && data.some((d) => !d);
  const Icon = ICONS[kind];
  const title = props.title || t(`werkblok.soort.${kind}`);
  const whoNames = who.map((id) => (id === me ? t("werkblok.ik") : (people[id] ?? "…"))).join(", ");

  return (
    <div ref={inBeeld} className="chart-block work-block" contentEditable={false} onKeyDown={(e) => e.stopPropagation()}>
      <header className="chart-head">
        <Icon aria-hidden />
        <span className="chart-title">{title}</span>
        <span className="muted chart-metric">
          {kind === "person" && whoNames ? `${whoNames} · ` : ""}
          {ids.length > 0 ? t("werkblok.aantalBorden", { n: ids.length }) : ""}
          {pageFilterActive(pageFilter) && kind !== "updates" ? ` · ${t("paginafilter.actief")}` : ""}
        </span>
        {editable && (
          <button type="button" className="icon-btn" aria-label={t("werkblok.instellen")} aria-expanded={setup} onClick={() => setSetup((s) => !s)}>
            <Settings2 aria-hidden />
          </button>
        )}
      </header>
      {setup && editable && <Settings props={props} update={update} targets={targets} people={people} />}
      {failed && <p className="db-error">{t("grafiek.kanNiet")}</p>}
      {ids.length === 0 && !editable && <p className="muted">{t("werkblok.nietIngesteld")}</p>}
      {ids.length > 0 && <Body kind={kind} props={props} items={items} sources={sources} updates={updates} today={today} who={who} people={people} />}
    </div>
  );
}

function Body({
  kind,
  props,
  items,
  sources,
  updates,
  today,
  who,
  people,
}: {
  kind: WorkKind;
  props: WorkProps;
  items: WorkItem[];
  sources: WorkSource[];
  updates: BoardUpdate[] | null;
  today: string;
  who: string[];
  people: Record<string, string>;
}) {
  if (kind === "updates") {
    if (!updates) return null;
    if (!updates.length) return <p className="muted">{t("werkblok.geenUpdates")}</p>;
    return (
      <ul className="work-updates">
        {updates.map((u) => (
          <li key={u.id}>
            <div className="work-update-head">
              <b>{u.automation ? t("werkblok.automatisering", { naam: u.automation }) : u.authorName}</b>
              <span className="muted">{u.reply ? t("werkblok.antwoordOp") : t("werkblok.op")}</span>
              <ItemLink id={u.rowId}>{u.rowTitle}</ItemLink>
              <span className="muted work-update-when">{u.boardTitle} · {ago(u.at)}</span>
            </div>
            {u.excerpt && <p className="work-update-body">{u.excerpt}</p>}
          </li>
        ))}
      </ul>
    );
  }
  if (!sources.length) return null;
  if (kind === "person") {
    const sections = personWork(items, who, today);
    if (!sections.length) return <p className="muted">{t("werkblok.niksOpen")}</p>;
    return (
      <div className="work-sections">
        {sections.map((s) => <Section key={s.key} label={s.label} items={s.items} today={today} late={s.key === "overdue"} people={who.length > 1 ? people : undefined} />)}
      </div>
    );
  }
  if (kind === "workload") {
    const only = parseList(props.people).length ? who : [];
    const rows = workload(items, today, only);
    if (!rows.length) return <p className="muted">{t("werkblok.niksOpen")}</p>;
    const max = Math.max(1, ...rows.map((r) => r.open));
    return (
      <ul className="chart-bars work-load">
        {rows.map((r) => (
          <li key={r.person}>
            <span className="chart-label" title={people[r.person]}>{people[r.person] ?? t("werkblok.onbekend")}</span>
            <span className="chart-track" title={t("werkblok.loadUitleg", { open: r.open, laat: r.overdue, week: r.week })}>
              <span className="chart-stack" style={{ width: `${(r.open / max) * 100}%` }}>
                {r.overdue > 0 && <span className="chart-seg" style={{ flexGrow: r.overdue, background: "var(--c-red-fg)" }} />}
                {r.open - r.overdue > 0 && <span className="chart-seg" style={{ flexGrow: r.open - r.overdue, background: "var(--c-blue-fg)" }} />}
              </span>
            </span>
            <span className="chart-value work-load-value">
              {r.open}
              {r.overdue > 0 && <span className="work-late"> · {t("werkblok.teLaatAantal", { n: r.overdue })}</span>}
              <span className="muted"> · {t("werkblok.dezeWeekAantal", { n: r.week })}</span>
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (kind === "battery") {
    const rows = battery(sources, items);
    const parts = [
      ["done", "green"],
      ["closed", "brown"],
      ["doing", "orange"],
      ["todo", "gray"],
      ["none", "gray"],
    ] as const;
    return (
      <ul className="work-battery">
        {rows.map((r) => (
          <li key={r.boardId}>
            <Link href={`/p/${r.boardId}`} className="work-battery-title">{r.title || "Naamloos"}</Link>
            <span className="work-battery-bar" role="img" aria-label={t("werkblok.batterijUitleg", { klaar: r.counts.done + r.counts.closed, bezig: r.counts.doing, tedoen: r.counts.todo + r.counts.none })}>
              {r.total === 0 && <span className="work-battery-empty" />}
              {parts.map(([key, color]) =>
                r.counts[key] > 0 ? (
                  <span
                    key={key}
                    style={{ flexGrow: r.counts[key], background: key === "none" ? "var(--secondary)" : key === "todo" ? TODO_FILL : `var(--c-${color}-fg)` }}
                    title={`${t(`werkblok.groep.${key}`)}: ${r.counts[key]}`}
                  />
                ) : null,
              )}
            </span>
            <span className="work-battery-pct">{t("werkblok.procentKlaar", { n: r.done })}</span>
          </li>
        ))}
        <li className="work-battery-legend muted">
          {(["done", "doing", "todo"] as const).map((k) => (
            <span key={k}>
              <span className="swatch" style={{ background: k === "todo" ? TODO_FILL : `var(--c-${k === "done" ? "green" : "orange"}-fg)` }} aria-hidden /> {t(`werkblok.groep.${k}`)}
            </span>
          ))}
        </li>
      </ul>
    );
  }
  const d = deadlinesThisWeek(items, today, props.overdue !== false);
  if (!d.overdue.length && !d.week.length) return <p className="muted">{t("werkblok.geenDeadlines")}</p>;
  return (
    <div className="work-sections">
      {d.overdue.length > 0 && <Section label={t("werkblok.teLaat")} items={d.overdue} today={today} people={people} late />}
      {d.week.length > 0 && <Section label={t("werkblok.dezeWeek")} items={d.week} today={today} people={people} />}
    </div>
  );
}
