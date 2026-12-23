"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Kanban, LayoutList, MoreHorizontal, Rows3, Search, Trash2 } from "lucide-react";
import { archiveOverviewAction, archiveRowAction, boardArchiveAction, deleteDatabaseRow, restoreArchivedRowAction, restoreDatabaseRow, setBoardArchivedAction, setGroupArchivedAction } from "@/app/actions";
import { AvatarFace } from "@/components/Avatar";
import { Popover } from "@/components/database/Popover";
import { WorkspaceLink } from "@/components/Preload";
import { showToast } from "@/components/Toast";
import { opslaan } from "@/components/opslaan";
import { offerUndo } from "@/components/UndoLayer";
import type { ArchiveBoardInfo, ArchiveEntry, ArchiveKind } from "@/lib/archive-list";
import { archiveMonth } from "@/lib/archive-model";
import { t, type TekstKey } from "@/lib/teksten";
import { vandaag } from "@/lib/datum";
import { RijDatum } from "@/components/Rij";
import { archiveRestoreStep, archiveTrashStep } from "@/lib/undo-steps";

const fullDate = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
const monthName = new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" });

const groupKey = (boardId: string, groupId: string) => `group:${boardId}:${groupId}`;
const keyOf = (e: Pick<ArchiveEntry, "kind" | "boardId" | "id">) => `${e.kind}:${e.boardId}:${e.id}`;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
const monthLabel = (m: string) => (m ? monthName.format(new Date(`${m}-01T00:00:00Z`)).replace(/^./, (c) => c.toUpperCase()) : t("archief.datumOnbekend"));

const KIND_ICON: Record<ArchiveKind, typeof Rows3> = { item: Rows3, group: LayoutList, board: Kanban };
const KIND_LABEL: Record<ArchiveKind, TekstKey> = { item: "archief.soortItem", group: "archief.soortGroep", board: "archief.soortBord" };

/**
 * Het archief (1.64), zoals in Monday: één tabel met alles wat gearchiveerd is (items, groepen, borden), met waar het
 * vandaan kwam, wie en wanneer. Zoeken (altijd in het hele archief), filteren op soort, bord en persoon, en per maand
 * bladeren. Terugzetten per regel, naar een gekozen groep, of meerdere tegelijk. Op de pagina Archief en (met `single`)
 * in het venster Archief van een bord.
 */
export function ArchiveList({
  entries: initial,
  boards,
  me,
  single = false,
  boardId,
  onChanged,
  today = vandaag(),
  initialQuery = "",
}: {
  entries: ArchiveEntry[];
  boards: ArchiveBoardInfo[];
  me: string;
  single?: boolean;
  /** Bij `single`: het bord, om na Ongedaan maken het archief opnieuw op te halen. */
  boardId?: string;
  onChanged?: () => void;
  /** Vandaag in Amsterdam; de pagina geeft hem mee, zodat server en browser dezelfde datum tonen. */
  today?: string;
  /** Een zoekterm uit de adresbalk (?q=), bijvoorbeeld vanuit Zoeken zonder treffers. */
  initialQuery?: string;
}) {
  const router = useRouter();
  const [entries, setEntries] = useState(initial);
  const [q, setQ] = useState(initialQuery);
  const [kind, setKind] = useState<ArchiveKind | "">("");
  const [board, setBoard] = useState("");
  const [by, setBy] = useState("");
  const [month, setMonth] = useState<string | null>(null); // null = alle maanden, "" = datum onbekend
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Terugzetten na elkaar: groepen en borden veranderen het schema, gelijktijdig zou dat botsen.
  const rij = useRef<Promise<unknown>>(Promise.resolve());
  const naElkaar = <T,>(doe: () => Promise<T>): Promise<T> => {
    const p = rij.current.then(doe, doe);
    rij.current = p.catch(() => undefined);
    return p;
  };
  const needle = q.trim().toLocaleLowerCase("nl");
  const boardInfo = useMemo(() => new Map(boards.map((b) => [b.id, b])), [boards]);

  // Items in een gearchiveerde groep staan onder hun groep (openklappen), behalve als je zoekt of alleen items wilt zien.
  const flat = Boolean(needle) || kind === "item";
  const children = useMemo(() => {
    const m = new Map<string, ArchiveEntry[]>();
    for (const e of entries) {
      if (e.kind !== "item" || !e.inGroup) continue;
      const k = groupKey(e.boardId, e.inGroup.id);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return m;
  }, [entries]);
  // Alle filters behalve de maand: daarop tellen we de maanden.
  const filtered = useMemo(() => {
    const hit = (s: string) => s.toLocaleLowerCase("nl").includes(needle);
    // Items waarvan de groep als regel in de lijst staat (die klap je open).
    const groups = new Set(entries.filter((g) => g.kind === "group").map((g) => groupKey(g.boardId, g.id)));
    return entries.filter((e) => {
      if (!flat && e.kind === "item" && e.inGroup && groups.has(groupKey(e.boardId, e.inGroup.id))) return false;
      if (kind && e.kind !== kind) return false;
      if (board && e.boardId !== board) return false;
      if (by && e.archivedBy?.id !== by) return false;
      if (needle && !hit(e.title) && !hit(e.boardTitle) && !hit(e.from?.name ?? "") && !hit(e.inGroup?.name ?? "")) return false;
      return true;
    });
  }, [entries, needle, kind, board, by, flat]);

  const months = useMemo(() => {
    const count = new Map<string, number>();
    for (const e of filtered) count.set(archiveMonth(e.archivedAt), (count.get(archiveMonth(e.archivedAt)) ?? 0) + 1);
    // Nieuwste maand eerst, "datum onbekend" achteraan.
    return [...count.entries()].sort((a, b) => (!a[0] ? 1 : !b[0] ? -1 : b[0].localeCompare(a[0])));
  }, [filtered]);
  // Zoeken gaat altijd over het hele archief: dan telt de maandkeuze niet.
  const activeMonth = needle ? null : month;
  const shown = activeMonth === null ? filtered : filtered.filter((e) => archiveMonth(e.archivedAt) === activeMonth);

  const people = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of entries) if (e.archivedBy) m.set(e.archivedBy.id, e.archivedBy.name);
    return [...m.entries()].filter(([id]) => id !== me).sort((a, b) => a[1].localeCompare(b[1], "nl"));
  }, [entries, me]);
  const boardChoices = useMemo(() => [...new Map(entries.map((e) => [e.boardId, e.boardTitle])).entries()].sort((a, b) => a[1].localeCompare(b[1], "nl")), [entries]);

  const stepMonth = (dir: 1 | -1) => {
    // De maanden staan nieuwste eerst; "vorige" is dus verder in de lijst.
    const list = months.map(([m]) => m);
    if (!list.length) return;
    const i = month === null ? -1 : list.indexOf(month);
    const next = i === -1 ? (dir === -1 ? 0 : list.length - 1) : i - dir;
    setMonth(next < 0 || next >= list.length ? null : list[next]!);
  };

  const drop = (keys: string[]) => {
    const gone = new Set(keys);
    setEntries((cur) =>
      cur.filter((e) => {
        if (gone.has(keyOf(e))) return false;
        // Een teruggezette groep neemt zijn items mee terug naar het bord.
        if (e.kind === "item" && e.inGroup && gone.has(keyOf({ kind: "group", boardId: e.boardId, id: e.inGroup.id }))) return false;
        return true;
      }),
    );
    setSelected((cur) => new Set([...cur].filter((k) => !gone.has(k))));
  };

  /** Mislukt: de regels (en de items van een groep) weer op hun plek. */
  const zetInBeeld = (voor: ArchiveEntry[], keys: string[]) => {
    const terug = new Set(keys);
    const plek = new Map(voor.map((e, i) => [keyOf(e), i]));
    const waar = (e: ArchiveEntry) => plek.get(keyOf(e)) ?? voor.length;
    setEntries((cur) => {
      const er = new Set(cur.map(keyOf));
      const weer = voor.filter((e) => !er.has(keyOf(e)) && (terug.has(keyOf(e)) || (e.kind === "item" && e.inGroup && terug.has(keyOf({ kind: "group", boardId: e.boardId, id: e.inGroup.id })))));
      return [...cur, ...weer].sort((a, b) => waar(a) - waar(b));
    });
  };

  /** Eén regel terugzetten; geeft een foutmelding terug als het niet lukt. */
  const restoreOne = async (e: ArchiveEntry, toGroup?: string | null): Promise<string | null> => {
    if (e.kind === "item") {
      const r = await restoreArchivedRowAction(e.id, toGroup ?? e.from?.id ?? null);
      return r.ok ? null : r.error;
    }
    if (e.kind === "group") {
      const r = await setGroupArchivedAction(e.boardId, e.id, false);
      return r.ok ? null : r.error;
    }
    const r = await setBoardArchivedAction(e.id, false);
    return r.ok ? null : r.error;
  };

  /** Na Ongedaan maken: het archief opnieuw ophalen (datum en "door" komen van de server), en het bord bijwerken. */
  const refetch = async () => {
    const r = await (single && boardId ? boardArchiveAction(boardId) : archiveOverviewAction()).catch(() => null);
    if (r?.ok) setEntries(r.entries);
    onChanged?.();
  };
  /** Ongedaan maken na terugzetten (F3): weer in het archief. */
  const undoRestore = (list: ArchiveEntry[]) =>
    archiveRestoreStep(list, {
      archiveItem: (rowId) => archiveRowAction(rowId),
      archiveGroup: (board, groupId) => setGroupArchivedAction(board, groupId, true),
      archiveBoard: (board) => setBoardArchivedAction(board, true),
      after: refetch,
    });

  const restore = async (e: ArchiveEntry, toGroup?: { id: string; name: string } | null) => {
    const voor = entries;
    const out = await opslaan({
      apply: () => drop([keyOf(e)]),
      send: () => naElkaar(() => restoreOne(e, toGroup?.id)),
      failure: (error) => error,
      revert: () => zetInBeeld(voor, [keyOf(e)]),
    });
    if (!out.ok) return;
    const href = e.kind === "item" ? `/p/${e.id}` : `/p/${e.boardId}`;
    // "Openen" (naar het bord of item) en "Ongedaan maken" in dezelfde melding.
    const open = [{ label: e.kind === "board" ? t("archief.openen") : e.boardTitle, run: () => void router.push(href) }];
    const text =
      e.kind === "item"
        ? t("archief.teruggezet", { item: e.title || t("item.naamloos"), groep: toGroup?.name ?? e.from?.name ?? boardInfo.get(e.boardId)?.groups[0]?.name ?? "de eerste groep" })
        : e.kind === "group"
          ? t("archief.groepTeruggezet", { groep: e.title })
          : t("archief.bordTeruggezet", { bord: e.title });
    offerUndo(text, undoRestore([e]), { actions: open, success: true });
    onChanged?.();
  };

  const restoreSelected = async () => {
    const list = entries.filter((e) => selected.has(keyOf(e)) && e.canRestore);
    const voor = entries;
    drop(list.map(keyOf));
    const done: string[] = [];
    let error: string | null = null;
    for (const e of list) {
      const err = await naElkaar(() => restoreOne(e)).catch(() => t("archief.mislukt"));
      if (err) error ??= err;
      else done.push(keyOf(e));
    }
    if (done.length < list.length) zetInBeeld(voor, list.map(keyOf).filter((k) => !done.includes(k)));
    const back = list.filter((e) => done.includes(keyOf(e)));
    // Eén stap voor de hele selectie. Lukte een deel niet, dan staat dat in dezelfde melding.
    const text = t("archief.meerTeruggezet", { n: back.length });
    if (back.length) offerUndo(error ? `${text}. ${error}` : text, undoRestore(back), { success: !error });
    else if (error) showToast(error, { error: true });
    if (done.length) onChanged?.();
  };

  /** Besluit 47: geen vraag vooraf, wel Ongedaan maken (het item komt terug, nog steeds in het archief). */
  const trash = async (e: ArchiveEntry) => {
    const voor = entries;
    const out = await opslaan({ apply: () => drop([keyOf(e)]), send: () => naElkaar(() => deleteDatabaseRow(e.id)), revert: () => zetInBeeld(voor, [keyOf(e)]) });
    if (!out.ok) return;
    offerUndo(t("archief.inPrullenbak", { item: e.title || t("item.naamloos") }), archiveTrashStep(e, { restoreRow: (rowId) => restoreDatabaseRow(rowId), after: refetch }), {
      actions: [{ label: t("ongedaan2.prullenbak"), run: () => void router.push("/prullenbak") }],
    });
    onChanged?.();
  };

  const toggle = (set: Set<string>, k: string) => {
    const next = new Set(set);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    return next;
  };
  const selectable = shown.filter((e) => e.canRestore);
  const allSelected = selectable.length > 0 && selectable.every((e) => selected.has(keyOf(e)));
  const filtering = Boolean(needle || kind || board || by || month !== null);

  if (!entries.length) {
    return (
      // Lege staat (F2): wat hier komt en hoe het er komt.
      <p className="muted archive-empty">
        <Archive aria-hidden /> {single ? t("archief.leegBord") : t("staat.archief.leeg")}
        {!single && <WorkspaceLink href="/borden" className="btn small">{t("staat.archief.naarBorden")}</WorkspaceLink>}
      </p>
    );
  }

  const row = (e: ArchiveEntry, nested = false) => {
    const k = keyOf(e);
    const Icon = KIND_ICON[e.kind];
    const kids = e.kind === "group" ? (children.get(groupKey(e.boardId, e.id)) ?? []) : [];
    const expanded = open.has(k);
    const href = e.kind === "item" ? `/p/${e.id}` : `/p/${e.boardId}`;
    const groupRef = e.kind === "item" ? (e.inGroup ?? e.from) : null;
    const targets = e.kind === "item" ? (boardInfo.get(e.boardId)?.groups ?? []) : [];
    return (
      <Fragment key={k}>
        <tr data-rij={k} className={"archive-row" + (nested ? " is-nested" : "") + (selected.has(k) ? " is-selected" : "")}>
          <td className="archive-check">
            {e.canRestore && !nested && (
              <label className="archive-check-hit">
                <input type="checkbox" checked={selected.has(k)} onChange={() => setSelected((s) => toggle(s, k))} aria-label={t("archief.selecteer", { naam: e.title || t("item.naamloos") })} />
              </label>
            )}
          </td>
          <td className="archive-name">
            <span className="archive-name-inner">
              {e.kind === "group" && kids.length > 0 ? (
                <button
                  type="button"
                  className="icon-btn archive-expand"
                  aria-expanded={expanded}
                  aria-label={t(expanded ? "archief.groepItemsVerbergen" : "archief.groepItemsTonen", { groep: e.title })}
                  onClick={() => setOpen((s) => toggle(s, k))}
                >
                  {expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </button>
              ) : (
                <span className="archive-expand-space" aria-hidden />
              )}
              <WorkspaceLink board={e.kind !== "item"} href={href} data-open="" className="archive-item-title" title={e.title} style={e.kind === "group" ? { color: `var(--c-${e.inGroup?.color ?? "gray"}-fg)` } : undefined}>
                {e.title || t("item.naamloos")}
              </WorkspaceLink>
              {e.kind === "item" && e.count > 0 && <span className="muted small">{t("archief.subitems", { n: e.count })}</span>}
              {e.kind === "group" && <span className="muted small">{t("archief.items", { n: kids.length })}</span>}
            </span>
          </td>
          <td className="archive-kind">
            <span className="archive-kind-inner">
              <Icon aria-hidden /> {t(KIND_LABEL[e.kind])}
            </span>
          </td>
          <td className="archive-from">
            <span className="archive-crumbs" title={[single ? null : e.space, single || e.kind === "board" ? null : e.boardTitle, groupRef?.name].filter(Boolean).join(" › ")}>
              {!single && e.kind !== "board" && (
                <>
                  <span className="muted">{e.space}</span>
                  <ChevronRight aria-hidden />
                  <WorkspaceLink board href={`/p/${e.boardId}`}>{e.boardTitle}</WorkspaceLink>
                </>
              )}
              {!single && e.kind === "board" && <span className="muted">{e.space}</span>}
              {single && e.kind === "group" && <span className="muted">{e.boardTitle}</span>}
              {groupRef && (
                <>
                  {!single && <ChevronRight aria-hidden />}
                  <span className="archive-group-dot" style={{ ["--group-color" as string]: `var(--c-${groupRef.color}-fg)` }} />
                  <span title={e.inGroup ? t("archief.inGroep", { groep: e.inGroup.name }) : undefined}>
                    {groupRef.name}
                    {e.inGroup && !nested && e.kind === "item" && <span className="muted"> ({t("archief.gearchiveerdeGroep").toLowerCase()})</span>}
                  </span>
                </>
              )}
            </span>
          </td>
          <td className="archive-by">
            {e.archivedBy ? (
              <span className="archive-person">
                <span className="mb-avatar small">
                  <AvatarFace userId={e.archivedBy.id}>{initials(e.archivedBy.name)}</AvatarFace>
                </span>
                <span title={e.archivedBy.name}>{e.archivedBy.name}</span>
              </span>
            ) : (
              <span className="muted">—</span>
            )}
          </td>
          <td className="archive-date">
            {/* Dezelfde datumnotatie als in de andere lijsten (F1); de precieze datum en tijd in de tooltip. */}
            {e.archivedAt ? (
              <RijDatum value={e.archivedAt} today={today} deadline={false} tijd="vandaag" title={fullDate.format(new Date(e.archivedAt))} />
            ) : (
              <span className="muted" title={t("archief.datumOnbekendUitleg")}>
                {t("archief.onbekend")}
              </span>
            )}
          </td>
          <td className="archive-action">
            {e.canRestore && (
              <button
                type="button"
                className="btn small ghost"
                onClick={() => void restore(e)}
                title={e.kind === "item" ? (e.from ? t("archief.terugNaar", { groep: e.from.name }) : undefined) : e.kind === "group" ? t("archief.groepTerugzetten") : t("archief.bordTerugzetten")}
              >
                <ArchiveRestore aria-hidden /> {t("archief.terugzetten")}
              </button>
            )}
            <Popover label={t("archief.meer", { naam: e.title || t("item.naamloos") })} trigger={<MoreHorizontal aria-hidden />} triggerClassName="icon-btn" width={240}>
              {(close) => (
                <div className="menu">
                  <WorkspaceLink board={e.kind !== "item"} href={href} className="menu-item" onClick={close}>
                    <ExternalLink aria-hidden /> {t("archief.openen")}
                  </WorkspaceLink>
                  {e.canRestore && e.kind === "item" && targets.length > 0 && (
                    <>
                      <div className="menu-heading">{t("archief.terugzettenNaar")}</div>
                      {targets.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className="menu-item"
                          onClick={() => {
                            close();
                            void restore(e, g);
                          }}
                        >
                          <span className="archive-group-dot" style={{ ["--group-color" as string]: `var(--c-${g.color}-fg)` }} /> {g.name || t("item.naamloos")}
                        </button>
                      ))}
                    </>
                  )}
                  {e.canRestore && e.kind === "item" && (
                    <button
                      type="button"
                      className="menu-item danger"
                      onClick={() => {
                        close();
                        void trash(e);
                      }}
                    >
                      <Trash2 aria-hidden /> {t("archief.naarPrullenbak")}
                    </button>
                  )}
                </div>
              )}
            </Popover>
          </td>
        </tr>
        {expanded && kids.map((c) => row(c, true))}
      </Fragment>
    );
  };

  // Bij "alle maanden" een kopregel per maand, zodat je ziet waar je bent in de tijd.
  let lastMonth: string | null = null;

  return (
    <div className={"archive" + (single ? " is-single" : "")}>
      <div className="archive-toolbar">
        <label className="boards-search archive-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("archief.zoekenOveral")} aria-label={t("archief.zoekenOveral")} />
        </label>
        <select className="archive-filter" value={kind} onChange={(e) => setKind(e.target.value as ArchiveKind | "")} aria-label={t("archief.kolomSoort")}>
          <option value="">{t("archief.alleSoorten")}</option>
          <option value="item">{t("archief.alleenItems")}</option>
          <option value="group">{t("archief.alleenGroepen")}</option>
          {!single && <option value="board">{t("archief.alleenBorden")}</option>}
        </select>
        {!single && boardChoices.length > 1 && (
          <select className="archive-filter" value={board} onChange={(e) => setBoard(e.target.value)} aria-label={t("archief.soortBord")}>
            <option value="">{t("archief.alleBorden")}</option>
            {boardChoices.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        )}
        <select className="archive-filter" value={by} onChange={(e) => setBy(e.target.value)} aria-label={t("archief.kolomDoor")}>
          <option value="">{t("archief.iedereen")}</option>
          <option value={me}>{t("archief.doorMij")}</option>
          {people.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <span className="archive-period">
          <span className="muted small">{t("archief.periode")}</span>
          <select
            className="archive-filter"
            value={activeMonth === null ? "*" : activeMonth}
            disabled={Boolean(needle)}
            title={needle ? t("archief.zoektOveral") : undefined}
            onChange={(e) => setMonth(e.target.value === "*" ? null : e.target.value)}
            aria-label={t("archief.periode")}
          >
            <option value="*">
              {t("archief.alleMaanden")} ({filtered.length})
            </option>
            {months.map(([m, n]) => (
              <option key={m || "onbekend"} value={m}>
                {monthLabel(m)} ({n})
              </option>
            ))}
          </select>
          <button type="button" className="icon-btn" disabled={Boolean(needle) || !months.length} onClick={() => stepMonth(-1)} aria-label={t("archief.vorigeMaand")} title={t("archief.vorigeMaand")}>
            <ChevronLeft aria-hidden />
          </button>
          <button type="button" className="icon-btn" disabled={Boolean(needle) || !months.length} onClick={() => stepMonth(1)} aria-label={t("archief.volgendeMaand")} title={t("archief.volgendeMaand")}>
            <ChevronRight aria-hidden />
          </button>
        </span>
      </div>

      {selected.size > 0 && (
        <div className="archive-bulk" role="region" aria-label={t("archief.geselecteerd", { n: selected.size })}>
          <span>{t("archief.geselecteerd", { n: selected.size })}</span>
          <button type="button" className="btn small" onClick={() => void restoreSelected()}>
            <ArchiveRestore aria-hidden /> {t("archief.selectieTerugzetten")}
          </button>
          <button type="button" className="btn small ghost" onClick={() => setSelected(new Set())}>
            {t("archief.selectieWissen")}
          </button>
        </div>
      )}

      {!shown.length ? (
        <p className="muted archive-empty">
          {needle ? t("archief.geenResultaat", { q }) : t("archief.geenInPeriode")}
          {filtering && (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                setQ("");
                setKind("");
                setBoard("");
                setBy("");
                setMonth(null);
              }}
            >
              {t("archief.filtersWissen")}
            </button>
          )}
        </p>
      ) : (
        <div className="tablewrap archive-table-wrap">
          <table className="list archive-table">
            <thead>
              <tr>
                <th className="archive-check">
                  {selectable.length > 0 && (
                    <label className="archive-check-hit">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map(keyOf)))}
                        aria-label={t("archief.alles")}
                      />
                    </label>
                  )}
                </th>
                <th>{t("archief.kolomNaam")}</th>
                <th>{t("archief.kolomSoort")}</th>
                <th>{t("archief.kolomUit")}</th>
                <th>{t("archief.kolomDoor")}</th>
                <th>{t("archief.kolomDatum")}</th>
                <th className="archive-action">{t("archief.kolomActie")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => {
                const m = archiveMonth(e.archivedAt);
                const head = activeMonth === null && m !== lastMonth && months.length > 1;
                lastMonth = m;
                return (
                  <Fragment key={keyOf(e)}>
                    {head && (
                      <tr className="archive-month">
                        <td colSpan={7}>{monthLabel(m)}</td>
                      </tr>
                    )}
                    {row(e)}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
