"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CalendarClock, Check, ChevronDown, ChevronRight, CornerDownRight, MoonStar, Play, SkipForward, Sun, Sunrise, Trash2, X } from "lucide-react";
import { DeadlinePicker } from "@/components/DeadlinePicker";
import { ItemLink } from "@/components/ItemPanel";
import { LabsLabel, LabsRegel } from "@/components/Labs";
import { opMac, useCommando } from "@/components/Toetsen";
import { Popover } from "@/components/database/Popover";
import { metToets } from "@/lib/commandos";
import type { Task } from "@/lib/databases";
import { dagInfo, formatDay } from "@/lib/datum";
import type { DayProposal, ProposalItem, ProposalReason } from "@/lib/day-proposal-model";
import { postponeChoices } from "@/lib/my-work-model";
import { t, type TekstKey } from "@/lib/teksten";

const voornaam = (name: string) => name.trim().split(/\s+/)[0] || name;
const naam = (x: Task) => x.title || "Naamloos";

/** De reden in gewone taal, zoals "Kim wacht hierop" of "stond vrijdag op Mijn dag". */
export function reasonText(r: ProposalReason, today: string): string {
  const dag = (day: string) => formatDay(day, { today, inZin: true });
  switch (r.kind) {
    case "question": return t("dagstart.reden.vraag", { naam: voornaam(r.author), wanneer: formatDay(r.at, { today, inZin: true }) });
    case "today": return t("dagstart.reden.vandaag");
    case "reminder": return r.day === today ? t("dagstart.reden.herinnering") : t("dagstart.reden.terug", { dag: dag(r.day) });
    case "carried": return t("dagstart.reden.eerder", { dag: dag(r.day) });
    case "doing": return t("dagstart.reden.bezig");
    case "late": return t("dagstart.reden.teLaat", { dag: dag(r.day) });
  }
}

/**
 * De kaart "Voorstel voor vandaag", boven de bekende vakken. Hij staat vast zolang de pagina open is: iets wat je
 * intussen afvinkt, blijft staan met een vinkje. Overnemen zet alles op Mijn dag; verder verandert er niets.
 */
export function DayStartCard({ proposal, tasks, today, small, enter, onTake, onWalk, onAway, onSmall }: {
  proposal: DayProposal;
  tasks: ReadonlyMap<string, Task>;
  today: string;
  small: boolean;
  /** Hier zet de kaart wat Enter doet als de focus nergens op staat: de hele dag in één toets. */
  enter: RefObject<(() => void) | null>;
  onTake: (ids: string[]) => void;
  onWalk: () => void;
  onAway: () => void;
  onSmall: (small: boolean) => void;
}) {
  const [more, setMore] = useState(false);
  const { items, rest, late } = proposal;
  const names = useRef(new Map([...items, ...rest].map(({ id }) => [id, tasks.get(id)?.title ?? ""])));
  const open = (list: ProposalItem[]) => list.filter((x) => tasks.has(x.id)).map((x) => x.id);
  const take = () => onTake([...open(items), ...(more ? open(rest) : [])]);
  useEffect(() => {
    enter.current = !small && items.length > 0 ? take : null;
    return () => void (enter.current = null);
  });
  const line = ({ id, reason }: ProposalItem) => {
    const task = tasks.get(id);
    return (
      <li key={id} className={task ? undefined : "is-klaar"}>
        {task ? <ItemLink id={id} className="mw-title">{naam(task)}</ItemLink> : <span className="mw-title"><Check aria-hidden /> {names.current.get(id) || "Naamloos"}</span>}
        <span className="muted">{task ? reasonText(reason, today) : t("dagstart.klaar")}</span>
      </li>
    );
  };
  if (small) return (
    <button type="button" className="mw-start-small" aria-expanded={false} onClick={() => onSmall(false)}>
      <ChevronRight aria-hidden /> <Sunrise aria-hidden /> {t("dagstart.titel")} <span className="muted">{items.length}</span>
    </button>
  );
  return (
    <section className="mw-start" aria-labelledby="dagstart-kop">
      <header>
        <h2 id="dagstart-kop"><Sunrise aria-hidden /> {t("dagstart.titel")} {items.length > 0 && <span className="muted">{items.length}</span>}</h2>
        <LabsLabel flag="dagstart" />
      </header>
      <LabsRegel flag="dagstart" />
      {items.length > 0 ? <ol className="mw-start-list">{items.map(line)}{more && rest.map(line)}</ol> : <p className="muted">{t("dagstart.alleenTeLaat")}</p>}
      {rest.length > 0 && !more && <button type="button" className="mw-start-more" onClick={() => setMore(true)}>{rest.length === 1 ? t("dagstart.nogEen") : t("dagstart.nog", { n: rest.length })}</button>}
      <div className="mw-start-knoppen">
        {items.length > 0 && <button type="button" className="btn primary small" onClick={take} title={t("dagstart.overnemenUitleg")}><Sun aria-hidden /> {t("dagstart.overnemen")} <span className="alleen-muis">(Enter)</span></button>}
        {late.length > 0 && <button type="button" className="btn small" onClick={onWalk}><Play aria-hidden /> {t("dagstart.doorlopenKort")} <span className="muted">{t("dagstart.doorlopenAantal", { n: late.length })}</span></button>}
        <button type="button" className="btn ghost small" onClick={onAway}>{t("dagstart.vandaagNiet")}</button>
        <button type="button" className="btn ghost small" title={t("dagstart.nietMeerUitleg")} onClick={() => onSmall(true)}>{t("dagstart.nietMeer")}</button>
      </div>
    </section>
  );
}

/** Parkeren: een dag kiezen waarop de to-do terugkomt. */
export function ParkMenu({ today, onPick }: { today: string; onPick: (day: string) => void }) {
  return (
    <div className="menu deadline-picker">
      {postponeChoices(today).filter((c) => c.key !== "today").map((c) => (
        <button key={c.key} type="button" className="menu-item" onClick={() => onPick(c.day)}>
          {c.key === "tomorrow" ? <Sunrise aria-hidden /> : <CalendarClock aria-hidden />} {t(c.key === "tomorrow" ? "verzetten.morgen" : "verzetten.volgendeWeek")} {c.key !== "tomorrow" && <span className="muted">{formatDay(c.day, { today })}</span>}
        </button>
      ))}
      <form className="deadline-picker-own" onSubmit={(e) => {
        e.preventDefault();
        const day = new FormData(e.currentTarget).get("dag");
        if (typeof day === "string" && day > today) onPick(day);
      }}>
        <CalendarClock aria-hidden />
        <input type="date" name="dag" min={today} required aria-label={t("dagstart.parkeerDag")} />
        <button type="submit" className="btn small">{t("dagstart.parkeren")}</button>
      </form>
      <p className="muted pop-note">{t("dagstart.parkeerUitleg")}</p>
    </div>
  );
}

/**
 * "Deze schuif je steeds door. Parkeren?" vragen we één keer per to-do (4.2). Per apparaat onthouden: dat is genoeg, en
 * een extra keer op je telefoon is geen ramp. De oudste vallen er na een tijd uit.
 */
const GEVRAAGD = "hb-parkeren-gevraagd";
const gevraagd = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(GEVRAAGD) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};
const onthoudGevraagd = (id: string) => {
  try {
    localStorage.setItem(GEVRAAGD, JSON.stringify([...gevraagd().filter((x) => x !== id), id].slice(-200)));
  } catch {
    // Geen opslag (privévenster): dan komt de vraag nog eens terug.
  }
};

/**
 * Doorlopen: wat te laat is, één voor één. Spatie klaar, M op Mijn dag, L later voor mij (een to-do zonder datum:
 * parkeren tot een dag), D deadline, J overslaan. Bij een item op een bord staat er vooraf bij wat het hele team merkt.
 * Ctrl+Z zet terug wat je net deed.
 */
export function WalkThrough({ queue, tasks, today, planned, postponed, finishPanel, onFinish, onPlan, onLater, onDeadline, onPark, onRemove, titel, onClose }: {
  queue: string[];
  tasks: ReadonlyMap<string, Task>;
  today: string;
  planned: ReadonlySet<string>;
  postponed: ReadonlySet<string>;
  /** De vraag bij afvinken (R38), als die open staat voor deze taak. */
  finishPanel: (t: Task) => ReactNode;
  onFinish: (t: Task) => void;
  onPlan: (t: Task) => void;
  onLater: (t: Task) => void;
  onDeadline: (t: Task, day: string) => void;
  onPark: (t: Task, day: string) => void;
  /** Een eigen to-do zonder datum mag hier ook weg (met Ongedaan maken). */
  onRemove: (t: Task) => void;
  /** Wat je doorloopt: wat te laat is, of wat geen datum heeft. */
  titel: "laat" | "geen";
  onClose: () => void;
}) {
  const kop = t(titel === "geen" ? "dagstart.zonderDatumTitel" : "dagstart.doorlopenTitel");
  const [at, setAt] = useState(0);
  const root = useRef<HTMLElement>(null);
  const mac = opMac();
  // Afgevinkt is weg uit de lijst: dan vanzelf de volgende. Met Ongedaan maken staat hij er weer.
  let i = at;
  while (i < queue.length && !tasks.has(queue[i]!)) i++;
  const task = tasks.get(queue[i] ?? "");
  const next = () => setAt(i + 1);
  const back = () => {
    let j = i - 1;
    while (j >= 0 && !tasks.has(queue[j]!)) j--;
    if (j >= 0) setAt(j);
  };
  const id = task?.id;
  // Zolang dit scherm open is, verandert er niets aan wat er staat; de volgende keer komt de vraag niet meer.
  const [alGevraagd] = useState(() => new Set(gevraagd()));
  const vraagParkeren = task?.kind === "todo" && postponed.has(task.id) && !alGevraagd.has(task.id);
  useEffect(() => {
    if (id && vraagParkeren) onthoudGevraagd(id);
  }, [id, vraagParkeren]);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: "nearest" });
  }, [id]);
  const act = (fn: (x: Task) => void, advance = true) => {
    if (!task) return;
    fn(task);
    if (advance) next();
  };
  const own = task?.kind === "todo";
  const kanParkeren = Boolean(own && task!.canEdit && !task!.repeat);
  // Zonder datum is er niets om door te schuiven: L kiest dan de dag waarop de to-do terugkomt.
  const laterIsParkeren = kanParkeren && !task!.day;
  const vrij = (e?: KeyboardEvent) => Boolean(task) && !document.querySelector(".popover") && !(e?.key === " " && (e.target as Element | null)?.closest?.("button, a"));
  const magWel = (e?: KeyboardEvent) => vrij(e) && task!.canEdit;
  useCommando("lijst.afhandelen", (e) => (magWel(e) ? act(onFinish, false) : false));
  useCommando("lijst.mijnDag", (e) => (vrij(e) ? act((x) => !planned.has(x.id) && onPlan(x)) : false));
  useCommando("lijst.later", (e) => {
    if (!(own ? magWel(e) : vrij(e))) return false;
    if (!laterIsParkeren) return act(onLater);
    root.current?.querySelector<HTMLElement>(".mw-walk-parkeer")?.click();
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".popover .deadline-picker .menu-item")?.focus());
  });
  useCommando("lijst.deadline", (e) => (magWel(e) ? root.current?.querySelector<HTMLElement>(".mw-walk-dag")?.click() : false));
  useCommando("lijst.volgende", (e) => (vrij(e) ? next() : false));
  useCommando("lijst.vorige", (e) => (vrij(e) ? back() : false));

  const tip = (key: TekstKey, cmd: string) => metToets(t(key), cmd, mac);
  return (
    <section ref={root} className="mw-start mw-walk" tabIndex={-1} aria-label={kop} onKeyDown={(e) => {
      if (e.key === "Escape" && !document.querySelector(".popover")) {
        e.stopPropagation();
        onClose();
      }
    }}>
      <header>
        <h2>{kop}</h2>
        {task && <span className="muted" aria-live="polite">{t("dagstart.stap", { n: i + 1, totaal: queue.length })}</span>}
        <button type="button" className="icon-btn" title={t("dagstart.stoppen")} aria-label={t("dagstart.stoppen")} onClick={onClose}><X aria-hidden /></button>
      </header>
      <progress className="mw-walk-balk" max={queue.length} value={i} aria-label={t("dagstart.voortgang")} />
      {!task ? (
        <div className="mw-walk-klaar">
          <p><Check aria-hidden /> {t(titel === "geen" ? "dagstart.zonderDatumGezien" : "dagstart.allesGezien")}</p>
          <button type="button" className="btn primary small" onClick={onClose}>{t("dagstart.naarMijnWerk")}</button>
        </div>
      ) : (
        <>
          <div className="mw-walk-taak">
            <ItemLink id={task.id} className="mw-title">{naam(task)}</ItemLink>
            <div className="mw-meta">
              {task.parentTitle && <span className="mw-parent"><CornerDownRight aria-hidden /> {task.parentTitle}</span>}
              <span className="muted">{own ? task.listName : `${task.databaseTitle}${task.groupName ? ` · ${task.groupName}` : ""}`}</span>
              {task.statusName && !own && <span className={`chip c-${task.statusColor ?? "gray"}`}>{task.statusName}</span>}
              {task.day && <span className="mw-walk-laat">{dagInfo(task.day, { today })?.text}</span>}
            </div>
            {vraagParkeren && <p className="mw-walk-vraag">{t("dagstart.steedsDoorgeschoven")}</p>}
          </div>
          {finishPanel(task) ?? (
            <div className="mw-start-knoppen">
              <button type="button" className="btn primary small" disabled={!task.canEdit} title={tip("dagstart.knopKlaar", "lijst.afhandelen")} onClick={() => act(onFinish, false)}><Check aria-hidden /> {t("dagstart.knopKlaar")}</button>
              <button type="button" className="btn small" disabled={planned.has(task.id)} title={tip("mijnDag.zetten", "lijst.mijnDag")} onClick={() => act(onPlan)}><Sun aria-hidden /> {planned.has(task.id) ? t("terug.gepland") : t("dagstart.knopMijnDag")}</button>
              <button type="button" className="btn small" disabled={own && !task.canEdit} title={laterIsParkeren ? undefined : own ? tip("dagstart.knopMorgen", "lijst.later") : tip("dagstart.laterUitleg", "lijst.later")} onClick={() => act(onLater)}><Sunrise aria-hidden /> {own ? t("dagstart.knopMorgen") : t("dagstart.knopLater")}</button>
              {task.canEdit && (
                <DeadlinePicker key={task.id} label={t("verzetten.titel")} triggerClassName="btn small mw-walk-dag" trigger={<><CalendarClock aria-hidden /> {t(titel === "geen" ? "dagstart.knopPlannen" : "dagstart.knopDeadline")}</>} current={task.day} today={today}
                  note={own ? undefined : t("verzetten.teamUitleg")} onPick={(day) => act((x) => onDeadline(x, day))} />
              )}
              {kanParkeren && (
                <Popover key={`park-${task.id}`} label={laterIsParkeren ? tip("dagstart.parkeren", "lijst.later") : t("dagstart.parkeren")} triggerClassName="btn small mw-walk-parkeer" trigger={<><MoonStar aria-hidden /> {t("dagstart.parkeren")}</>} width={290}>
                  {(close) => <ParkMenu today={today} onPick={(day) => (close(), act((x) => onPark(x, day)))} />}
                </Popover>
              )}
              {titel === "geen" && own && task.canEdit && (
                <button type="button" className="btn small" onClick={() => act(onRemove, false)}><Trash2 aria-hidden /> {t("dagstart.knopWeg")}</button>
              )}
              <button type="button" className="btn ghost small" title={tip("dagstart.knopOverslaan", "lijst.volgende")} onClick={next}><SkipForward aria-hidden /> {t("dagstart.knopOverslaan")}</button>
            </div>
          )}
          <p className="muted mw-walk-uitleg">{own ? t("dagstart.uitlegTodo") : t("dagstart.uitlegItem")}</p>
        </>
      )}
    </section>
  );
}

/**
 * Kwam er iets nieuws bij Zonder datum (MW-11), dan staat er één regel om dat meteen op te ruimen: "3 nieuw zonder
 * datum · Plannen · Parkeren · Weg". Alleen jouw eigen to-do's, en precies die nieuwe: een item op een bord van het team
 * gooi je hier nooit weg. Alles is met Ongedaan maken terug te draaien.
 */
export function NieuwZonderDatum({ tasks, today, onPlan, onPark, onRemove }: {
  tasks: Task[];
  today: string;
  onPlan: (tasks: Task[], day: string) => void;
  /** Alleen met Dagstart (Labs): zonder dat bestaat parkeren niet. */
  onPark?: (tasks: Task[], day: string) => void;
  onRemove: (tasks: Task[]) => void;
}) {
  if (!tasks.length) return null;
  return (
    <p className="mw-carry mw-nieuw" title={tasks.map(naam).slice(0, 12).join("\n")}>
      <span>{t("mijnWerk.nieuwGeenDatum", { n: tasks.length })}</span>
      <DeadlinePicker label={t("mijnWerk.planAlles")} triggerClassName="btn small" trigger={<><CalendarClock aria-hidden /> {t("mijnWerk.planAlles")}</>} current={null} today={today} onPick={(day) => onPlan(tasks, day)} />
      {onPark && (
        <Popover label={t("dagstart.parkeren")} triggerClassName="btn small" trigger={<><MoonStar aria-hidden /> {t("dagstart.parkeren")}</>} width={290}>
          {(close) => <ParkMenu today={today} onPick={(day) => (close(), onPark(tasks, day))} />}
        </Popover>
      )}
      <button type="button" className="btn ghost small" onClick={() => onRemove(tasks)}><Trash2 aria-hidden /> {t("dagstart.knopWeg")}</button>
    </p>
  );
}

/**
 * Alles wat te laat is naar vandaag (MW-11), voor iedereen, als zichtbare knop bij Te laat. Zijn het alleen je eigen
 * to-do's, dan gebeurt het meteen (met Ongedaan maken). Staat er een item van een bord bij, dan eerst de keuze: jouw
 * to-do's en die items apart, want bij een bord verandert de deadline voor het hele team; daar kan ook een herinnering
 * die alleen voor jou is.
 */
export function LateMenu({ tasks, today, onMove, onRemind }: { tasks: Task[]; today: string; onMove: (tasks: Task[]) => void; onRemind: (tasks: Task[]) => void }) {
  const todos = tasks.filter((x) => x.kind === "todo" && x.canEdit);
  const items = tasks.filter((x) => x.kind === "item");
  const editable = items.filter((x) => x.canEdit);
  if (!todos.length && !items.length) return null;
  const kop = t(!todos.length && !editable.length ? "teLaat.samen" : tasks.length === 1 ? "teLaat.een" : "teLaat.alles");
  if (!items.length) return <button type="button" className="mw-late-btn" title={t("teLaat.allesUitleg")} onClick={() => onMove(todos)}>{kop}</button>;
  const morgen = formatDay(postponeChoices(today)[1]!.day, { today, inZin: true });
  return (
    <Popover label={kop} triggerClassName="mw-late-btn" trigger={<>{kop} <ChevronDown aria-hidden /></>} width={310}>
      {(close) => (
        <div className="menu">
          {todos.length > 0 && (
            <button type="button" className="menu-item" onClick={() => (close(), onMove(todos))}>
              <Sun aria-hidden /> <span>{todos.length === 1 ? t("teLaat.todo") : t("teLaat.todos", { n: todos.length })}</span>
            </button>
          )}
          {editable.length > 0 && (
            <button type="button" className="menu-item" onClick={() => (close(), onMove(editable))}>
              <CalendarClock aria-hidden /> <span>{editable.length === 1 ? t("teLaat.item") : t("teLaat.items", { n: editable.length })}<small className="muted">{t("verzetten.teamUitleg")}</small></span>
            </button>
          )}
          {items.length > 0 && (
            <button type="button" className="menu-item" onClick={() => (close(), onRemind(items))}>
              <Sunrise aria-hidden /> <span>{t("teLaat.herinner", { dag: morgen })}<small className="muted">{t("dagstart.laterUitleg")}</small></span>
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}
