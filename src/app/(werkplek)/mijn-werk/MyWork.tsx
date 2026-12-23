"use client";

import { Rondleiding } from "@/components/Rondleiding";
import type { TeamKeuze } from "@/components/TeamKiezer";
import type { Rondleiding as RondleidingData } from "@/lib/nieuw-account";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AlertCircle, ArrowDown, CalendarPlus, ArrowRight, ArrowUp, Bell, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CornerDownRight, Flag, GripVertical, Link2, List, ListChecks, MessageCircleQuestion, MoonStar, MoreHorizontal, Pencil, Plus, Repeat as RepeatIcon, RotateCcw, Sun, SunDim, Unlink } from "lucide-react";
import { t as tx } from "@/lib/teksten";
import { useUnreadCount } from "@/lib/unread-client";
import { archiveRowAction, reopenTaskAction, deleteDatabaseRow, restoreDatabaseRow, rescheduleMyWork, setDayPlanAction, completeNoteTask, completionCheck, getMyFinished, getMyWork, deleteTaskListAction, moveMyWork, remindMyWork, quickAddMyWork, maakRegelItemAction, renameMyWork, restoreTaskListAction, saveTaskListAction, setReminderAction, setTodoItem, updateMyWork, unarchiveRowAction, undoCompleteNoteTask, undoQuickAddMyWork } from "@/app/actions";
import { ReturnSummary } from "./ReturnSummary";
import { DayLandscape } from "./DayLandscape";
import { ListChoice, ListFilterMenu } from "./TaskLists";
import { useLab, LabsRegel } from "@/components/Labs";
import { AfhandelenKnop } from "@/components/EvenAfhandelen";
import { FinishPanel, type FinishChoices } from "@/components/FinishPanel";
import { useVegen } from "@/components/useVegen";
import { EenRegelBalk, EenRegelLijst, itemOpdracht, useEenRegel, useRegelBron, type EenRegelStand } from "@/components/EenRegel";
import { bordVan, type RegelBord } from "@/lib/een-regel-model";
import { SnelRij } from "@/components/SnelRij";
import { DayStartCard, LateMenu, NieuwZonderDatum, ParkMenu, WalkThrough } from "./DayStart";
import type { DayStart } from "@/lib/day-proposal";
import { backSince, dayProposal, isParked, PLANNED_DAY } from "@/lib/day-proposal-model";
import { useNearViewport } from "@/components/useNearViewport";
import { ItemLink, openItem } from "@/components/ItemPanel";
import { ItemPicker } from "@/components/ItemPicker";
import { DeadlinePicker } from "@/components/DeadlinePicker";
import { Popover } from "@/components/database/Popover";
import { PriorityMenu, reminderLabel, ReminderMenu, RepeatMenu } from "@/components/database/notes-parts";
import { showToast } from "@/components/Toast";
import { offerUndo, rememberUndo, useUndoScope } from "@/components/UndoLayer";
import { opslaan } from "@/components/opslaan";
import { announceRowsChanged, ROWS_CHANGED } from "@/components/database/useDatabase";
import { attempt, hasPending, isNetworkError, setOffline, setOnlineAgain } from "@/lib/sync-queue";
import { useListSnapshot } from "@/components/useListSnapshot";
import type { ListSnapshot } from "@/lib/list-snapshot";
import type { Task } from "@/lib/databases";
import type { TaskList } from "@/lib/takenlijsten";
import { formatRepeat, parseRepeat, PRIORITY_NAMES, repeatLabel, type Priority } from "@/lib/notes-model";
import { plakRegels, type Plek, type Regel } from "@/lib/invoer-model";
import { opdrachtVan, waarTekst } from "@/lib/invoer-tekst";
import { ChipsOnder, Invoerregel, PlekChip, useInvoerveld, type Terug } from "@/components/Invoerregel";
import { dagInfo, dayClass, formatDay } from "@/lib/datum";
import { isNew, lateTasks, myWorkCounts, postponeChoices, sectionOf, sectionPlace, sectionTasks, myWorkSections, workRangeLabel, type MyWorkKey, type MyWorkSection } from "@/lib/my-work-model";
import { herinneringKort, laterOp, metVervangt } from "@/lib/herinnering-tekst";
import { addDays } from "@/lib/db-model";
import { carryOver, nudgeInPlan, placeInPlan, planIdsFor, removeFromPlan, type DayPlan } from "@/lib/day-plan-model";
import { DAY_START_COOKIE, MY_WORK_OPEN_COOKIE, serializeMyWorkOpen, writeUiCookie, type MyWorkOpen } from "@/lib/ui-prefs";
import { metToets } from "@/lib/commandos";
import { opMac, useCommando, useToetsScope } from "@/components/Toetsen";
import { inVenster, opRegelZelf, useLijstFocus } from "@/components/useLijstFocus";

/** Slepen naar en binnen Mijn dag (1.60). */
const PLAN_DRAG = "application/x-homebase-mijn-dag";

type Filter = "all" | "item" | "todo";
/** Te doen, of afgerond werk (#55): vandaag, of de afgelopen 14 dagen. */
type View = "open" | "today" | "recent";

const clock = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
const dayHeading = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long" });
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);


function greeting(hour: number) {
  if (hour < 6) return tx("overzicht.goedenacht");
  if (hour < 12) return tx("overzicht.goedemorgen");
  if (hour < 18) return tx("overzicht.goedemiddag");
  return tx("overzicht.goedenavond");
}

/** Een to-do die nog onderweg is naar de server (MW-1, MW-2): hij staat er al, maar kan nog niets. */
const TEMP = "nieuw-";

/** De regels voor de lijsttoetsen (3.2): elke taak met een eigen rij, behalve wat nog onderweg is. */
const RIJ = "li[data-row]:not([aria-busy])";
const rijId = (el: HTMLElement) => el.dataset.row;

/**
 * Typen werkt lokaal, ook als er honderden items opengeklapt zijn. Het veld is nooit alleen-lezen en wordt na Enter
 * meteen leeg: wat je doortypt, gaat niet verloren (MW-2). Vooraan staat een grijze chip "Mijn dag" (besluit 42);
 * Backspace aan het begin van het veld of een klik haalt hem weg, alleen voor deze to-do. Wat je typt en herkend wordt,
 * staat als chips onder de regel (F5, `Invoerregel.tsx`).
 */
function QuickTodo({ add, today }: { add: (regel: Regel, terug: Terug) => void; today: string }) {
  const id = useId();
  const plek: Plek = { vandaag: today, mijnDag: true };
  const { invoer, veld, verstuur, focus } = useInvoerveld({ plek, onSubmit: add });
  return (
    <form className="mw-add" onSubmit={(e) => { e.preventDefault(); verstuur(); }}>
      <Plus aria-hidden />
      <PlekChip invoer={invoer} plek={plek} naKlik={focus} />
      <input
        {...veld}
        placeholder={tx("mijnWerk.voorbeeld")}
        aria-label={tx("mijnWerk.nieuw")}
        aria-describedby={invoer.regel.stukken.length ? id : undefined}
        aria-description={invoer.regel.mijnDag ? tx("invoer.chipUitleg") : undefined}
      />
      <button type="submit" className="icon-btn" disabled={!invoer.heeftTekst} aria-label={tx("mijnWerk.toevoegen")} title={tx("mijnWerk.toevoegen")}>
        <ArrowRight aria-hidden />
      </button>
      <ChipsOnder invoer={invoer} vandaag={today} id={id} naKlik={focus} />
    </form>
  );
}

/**
 * De invoerregel met Eén regel (Labs-flag een-regel): dezelfde regel, waarin je met # een bord en met @ een collega kiest.
 * Vijf regels plakken wordt een vraag in plaats van één lange to-do.
 */
function QuickEenRegel({ add, addItem, addMany, today }: { add: (regel: Regel, terug: Terug) => void; addItem: (regel: Regel, bord: RegelBord, terug: Terug) => void; addMany: (regels: string[]) => void; today: string }) {
  const plek: Plek = { vandaag: today, mijnDag: true };
  const stand = useRegelBron(true);
  const [plak, setPlak] = useState<string[] | null>(null);
  const er = useRef<EenRegelStand | null>(null);
  const v = useInvoerveld({
    plek,
    opties: stand.opties(),
    mag: () => er.current?.mag() ?? true,
    onToets: (e) => {
      if (er.current?.onToets(e)) return true;
      if (e.key === "Escape" && plak) {
        setPlak(null);
        return true;
      }
      return false;
    },
    onSubmit: (regel, terug) => {
      // Het bord uit de regel, met de groep die je in de balk koos.
      const uitRegel = bordVan(regel, stand.bron), gekozen = er.current?.bord;
      const bord = uitRegel && gekozen?.id === uitRegel.id ? gekozen : uitRegel;
      if (bord) addItem(regel, bord, terug);
      else add(regel, terug);
    },
  });
  const { invoer, veld, focus } = v;
  const regel = useEenRegel({ stand, invoer, vandaag: today, el: v.el, zetTekst: v.zetTekst });
  er.current = regel;
  const opBord = Boolean(regel.bord);
  return (
    <>
    <form className="mw-add" onSubmit={(e) => { e.preventDefault(); v.verstuur(); }}>
      <Plus aria-hidden />
      <PlekChip invoer={invoer} plek={plek} naKlik={focus} uit={opBord} />
      <input
        {...veld}
        {...regel.aria}
        placeholder={tx("eenRegel.voorbeeld")}
        aria-label={tx("mijnWerk.nieuw")}
        onFocus={stand.laad}
        {...regel.volg}
        onPaste={(e) => {
          const p = plakRegels(e.clipboardData.getData("text"));
          if (!p) return;
          e.preventDefault();
          setPlak(p.regels.slice(0, 50));
        }}
      />
      <button type="submit" className="icon-btn" disabled={!invoer.heeftTekst} aria-label={tx("mijnWerk.toevoegen")} title={tx("mijnWerk.toevoegen")}>
        <ArrowRight aria-hidden />
      </button>
      {plak ? (
        <div className="invoer-onder" role="status">
          <span>{tx("eenRegel.plakVraag", { n: plak.length })}</span>
          <button type="button" className="btn small primary" autoFocus onClick={() => { setPlak(null); addMany(plak); focus(); }}>{tx("eenRegel.plakMaak", { n: plak.length })}</button>
          <button type="button" className="btn small" onClick={() => {
            const tekst = [invoer.tekst.trim(), ...plak].filter(Boolean).join(" ");
            setPlak(null);
            v.zetTekst(tekst, tekst.length);
          }}>{tx("eenRegel.plakEen")}</button>
        </div>
      ) : (
        <>
          <EenRegelLijst er={regel} />
          <EenRegelBalk er={regel} invoer={invoer} vandaag={today} naKlik={focus} />
        </>
      )}
    </form>
    <LabsRegel flag="een-regel" className="mw-add-labs" />
    </>
  );
}

/**
 * Toevoegen binnen een vak (MW-12): een rustige regel onderaan, die de dag van dat vak meegeeft. Na Enter blijf je in
 * het veld voor de volgende; Escape of leeg wegklikken zet de regel terug. Even hoog voor en na de klik.
 */
function VakToevoegen({ add, plek, vak }: { add: (regel: Regel, terug: Terug) => void; plek: Plek; vak: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { invoer, veld, focus, wis } = useInvoerveld({ plek, onSubmit: add });
  const naam = tx("vakToevoegen.voor", { vak });
  if (!open)
    return (
      <button type="button" className="mw-vak-add" aria-label={naam} title={naam} onClick={() => setOpen(true)}>
        <Plus aria-hidden /> {tx("vakToevoegen.knop")}
      </button>
    );
  return (
    <div className="mw-vak-add is-open" onBlur={(e) => {
      // Tekst die er nog staat, blijft staan; alleen een leeg veld klapt weer dicht.
      if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !e.currentTarget.querySelector("input")?.value.trim()) setOpen(false);
    }}>
      <Plus aria-hidden />
      <PlekChip invoer={invoer} plek={plek} naKlik={focus} />
      <input {...veld} autoFocus aria-label={naam} aria-describedby={invoer.regel.stukken.length ? id : undefined}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return veld.onKeyDown(e);
          wis();
          setOpen(false);
        }} />
      <ChipsOnder invoer={invoer} vandaag={plek.vandaag} id={id} naKlik={focus} />
    </div>
  );
}

/** De hele lijst blijft leesbaar en doorzoekbaar. Maak de menu's, datumkiezers en
 * knoppen pas bij naderen of focus aan. De titel en het vinkje blijven op hun plek. */
function WorkRow({ defer, children, ...props }: Omit<React.ComponentPropsWithoutRef<"li">, "children"> & {
  defer: boolean; children: (ready: boolean) => ReactNode;
}) {
  const { pending, placeholder, reveal } = useNearViewport<HTMLLIElement>(defer, "420px 0px");
  return (
    <li {...props} ref={placeholder} onFocusCapture={reveal} onPointerEnter={pending ? reveal : undefined}>
      {children(!pending)}
    </li>
  );
}

export function MyWork({ departure, initial, initialFinished, initialPlan = null, initialLists = [], dayStart = null, dayStartState = "open", initialOpen, today, hour = 12, unread, firstName, teamHref = "/borden", rondleiding = null, teamKeuze = null, side }: { departure?: string | null; initial: ListSnapshot<Task>; initialFinished: ListSnapshot<Task>; initialPlan?: DayPlan | null; initialLists?: TaskList[]; dayStart?: DayStart | null; dayStartState?: "open" | "klein" | "weg"; initialOpen?: MyWorkOpen; today: string; hour?: number; unread: number; firstName: string; teamHref?: string; rondleiding?: RondleidingData | null; teamKeuze?: TeamKeuze | null; side?: ReactNode }) {
  const eenRegel = useLab("een-regel");
  const { items: tasks, edit: setTasks, begin: beginTasks } = useListSnapshot(initial);
  const { items: finished, begin: beginFinished, edit: setFinished } = useListSnapshot(initialFinished);
  const [finishedError, setFinishedError] = useState(false);
  const [view, setView] = useState<View>("open");
  const viewRef = useRef<View>("open");
  const [plan, setPlan] = useState<DayPlan | null>(initialPlan);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);
  const [kind, setKind] = useState<Filter>("all");
  // Je takenlijsten. De gekozen lijst staat in het adres (?lijst=…), zodat herladen en een link hetzelfde laten zien.
  const [lists, setLists] = useState(initialLists);
  const gevraagd = useSearchParams().get("lijst");
  const list = lists.find((l) => l.id === gevraagd) ?? null;
  const pickList = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("lijst", id);
    else url.searchParams.delete("lijst");
    window.history.replaceState(null, "", url);
  };
  // Een lijst is een verfijning van To-do's: Alles, Items of To-do's kiezen zet hem weer uit.
  const filter: Filter = list ? "todo" : kind;
  const setFilter = (f: Filter) => {
    setKind(f);
    if (list) pickList(null);
  };
  // Open of dicht per vak: wat je zelf klapte, staat in een cookie, zodat de server het al goed tekent (MW-16, besluit 12).
  const [open, setOpen] = useState<MyWorkOpen>(() => initialOpen ?? {});
  const chosenOpen = useRef<MyWorkOpen>(initialOpen ?? {});
  const toggleSection = (key: MyWorkKey, isOpen: boolean) => {
    chosenOpen.current = { ...chosenOpen.current, [key]: !isOpen };
    writeUiCookie(MY_WORK_OPEN_COOKIE, serializeMyWorkOpen(chosenOpen.current));
    setOpen((o) => ({ ...o, [key]: !isOpen }));
  };
  // "Terug na afwezigheid" staat open na echte afwezigheid; anders als klein knopje in de kop (MW-14).
  const [returnOpen, setReturnOpen] = useState(Boolean(departure));
  // Nieuwe to-do's die nog onderweg zijn, en de rij die net is toegevoegd (licht kort op).
  const adding = useRef(0);
  const tempSeq = useRef(0);
  // Wat je hier zelf net toevoegde, is voor jou niet "nieuw sinds gisteren": anders verspringt de lijst terwijl je typt.
  const zelfGemaakt = useRef(new Set<string>());
  const inboxNul = useLab("inbox-naar-nul");
  const [fresh, setFresh] = useState<string | null>(null);
  // Naam aanpassen in de rij, en een to-do toevoegen onder een item (1.50).
  const [editing, setEditing] = useState<string | null>(null);
  const [addingUnder, setAddingUnder] = useState<string | null>(null);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  // L op een to-do zonder datum: het menu van die rij gaat open op Parkeren.
  const [parkeer, setParkeer] = useState<string | null>(null);
  const lijstRef = useRef<HTMLDivElement>(null);

  /** Afgerond werk (#55) opnieuw ophalen: bij een wijziging, en elke minuut alleen als je ernaar kijkt. */
  const reloadFinished = useCallback(() => {
    const request = beginFinished();
    getMyFinished(request.version).then(
      (fresh) => {
        request.apply(fresh);
        setFinishedError(false);
      },
      () => setFinishedError(true),
    );
  }, [beginFinished]);
  const showView = (v: View) => {
    viewRef.current = v;
    setView(v);
    if (v !== "open") reloadFinished();
  };

  /** Opnieuw laden; het afgeronde werk alleen bij een wijziging of als je ernaar kijkt (scheelt een vraag per minuut). */
  const reload = useCallback((withFinished = true) => {
    // Afgevinkt zonder verbinding (R49): niet opnieuw laden tot het is aangekomen, anders komt het terug.
    // Ook niet terwijl een nieuwe to-do onderweg is: dan zou zijn rij even verdwijnen.
    if (hasPending() || adding.current > 0) return;
    const openRequest = beginTasks();
    const finishedRequest = beginFinished();
    getMyWork(withFinished, openRequest.version, finishedRequest.version).then(
      ({ tasks, finished }) => {
        if (!hasPending()) {
          openRequest.apply(tasks);
          if (withFinished) {
            finishedRequest.apply(finished);
            setFinishedError(finished === null);
          }
        }
        setOnlineAgain();
      },
      (e) => isNetworkError(e) && setOffline(),
    );
  }, [beginTasks, beginFinished]);
  useEffect(() => {
    const changed = () => reload();
    const refresh = () => document.visibilityState === "visible" && reload(viewRef.current !== "open");
    window.addEventListener(ROWS_CHANGED, changed);
    window.addEventListener("focus", refresh);
    const t = setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener(ROWS_CHANGED, changed);
      window.removeEventListener("focus", refresh);
      clearInterval(t);
    };
  }, [reload]);

  const listId = list?.id;
  const inFilter = useCallback((t: Task) => (listId ? t.listId === listId : filter === "all" || t.kind === filter), [listId, filter]);
  const shown = useMemo(() => tasks.filter(inFilter), [tasks, inFilter]);
  const planIds = useMemo(() => planIdsFor(plan, today), [plan, today]);
  // Dagstart (Labs): het voorstel wordt één keer gemaakt, bij het openen, zodat de kaart nooit verspringt. Is je dag
  // al gevuld (ook op een ander apparaat), dan is er geen voorstel; één losse to-do op Mijn dag telt nog niet als plan.
  const lab = dayStart !== null;
  const [proposal] = useState(() => dayStart && planIdsFor(initialPlan, today).length < PLANNED_DAY
    ? dayProposal(tasks, { today, plan: initialPlan, questions: new Map(Object.entries(dayStart.questions)) }) : null);
  const [start, setStart] = useState(dayStartState);
  const [walk, setWalk] = useState<string[] | null>(null);
  const [walkSoort, setWalkSoort] = useState<"laat" | "geen">("laat");
  const startEnter = useRef<(() => void) | null>(null);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const keepStart = (value: "open" | "klein" | "weg") => {
    setStart(value);
    writeUiCookie(DAY_START_COOKIE, value === "klein" ? "klein" : value === "weg" ? today : null);
  };
  const showCard = view === "open" && !walk && start !== "weg" && Boolean(proposal && proposal.items.length + proposal.late.length > 0);
  // Geparkeerd: eigen to-do's zonder datum die je op een latere dag terug wilt zien. Zonder Labs verandert er niets.
  const parked = useMemo(() => (lab ? shown.filter((t) => isParked(t, today) && !planIds.includes(t.id)) : []), [lab, shown, today, planIds]);
  const active = useMemo(() => {
    const weg = new Set(parked.map((t) => t.id));
    return weg.size ? shown.filter((t) => !weg.has(t.id)) : shown;
  }, [shown, parked]);
  const [parkedOpen, setParkedOpen] = useState(false);
  const sections = useMemo(() => myWorkSections(active, today, planIds), [active, today, planIds]);
  const firstRows = useMemo(() => {
    const visible = sections.filter(s => vakOpen(s, open));
    return new Set(visible.flatMap(s => s.items.slice(0, 16)).slice(0, 16).map(t => t.id));
  }, [sections, open]);
  const carry = useMemo(() => carryOver(plan, today, new Set(tasks.map((t) => t.id))), [plan, today, tasks]);

  // Ongedaan maken (MW-9, F3): elke stap staat op de stapel van de hele app; zolang Mijn werk open is, laadt het na
  // terugdraaien opnieuw. Stappen lezen wat er nu op het scherm staat via deze refs (de conflictregel).
  useUndoScope("mijn-werk", { reload: () => reload() });
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const planRef = useRef(plan);
  planRef.current = plan;

  /** Mijn dag opslaan: meteen op het scherm, daarna op de server (alleen voor jou; deadlines blijven staan). */
  const savePlan = (ids: string[]) => {
    const before = plan;
    setPlan({ day: today, ids });
    setDayPlanAction(ids, today).catch(() => {
      setPlan(before);
      showToast(tx("mijnDag.nietGelukt"), { error: true });
    });
  };
  /**
   * Een wijziging aan Mijn dag als stap: terug naar `before` als de lijst nog is wat jij achterliet; anders alleen deze
   * taak terug op (of van) zijn plek, zodat wat je intussen anders deed blijft staan.
   */
  const planStep = (label: string, before: string[], after: string[], id: string | null) => ({
    label,
    scope: "mijn-werk",
    run: async () => {
      const current = planIdsFor(planRef.current, today);
      let ids = before;
      if (current.join() !== after.join()) {
        if (!id) return { restored: 0, skipped: 1 };
        const i = before.indexOf(id);
        ids = i < 0 ? removeFromPlan(current, id) : placeInPlan(current, id, before.slice(i + 1).find((x) => current.includes(x) && x !== id) ?? null);
      }
      setPlan({ day: today, ids });
      await setDayPlanAction(ids, today);
      return { restored: 1, skipped: 0 };
    },
  });
  /** Mijn dag aanpassen als één stap; met `toast` een melding met Ongedaan maken, anders alleen op de stapel (Ctrl+Z). */
  const changePlan = (ids: string[], step: { label: string; id: string | null; toast?: string }) => {
    const before = planIds;
    savePlan(ids);
    const s = planStep(step.label, before, ids, step.id);
    if (step.toast) offerUndo(step.toast, s);
    else rememberUndo(s);
  };
  const planIt = (t: Task, before: string | null = null) => {
    const wasPlanned = planIds.includes(t.id);
    const titel = t.title || "Naamloos";
    changePlan(placeInPlan(planIds, t.id, before), {
      label: wasPlanned ? tx("ongedaan.mijnDag") : tx("ongedaan.mijnDagGezet", { titel }),
      id: t.id,
      toast: wasPlanned ? undefined : tx("mijnDag.gezet", { titel }),
    });
  };
  /** Van Mijn dag halen (MW-9): nu met een melding en Ongedaan maken. */
  const unplan = (t: Task) => {
    const titel = t.title || "Naamloos";
    changePlan(removeFromPlan(planIds, t.id), { label: tx("ongedaan.mijnDagGehaald", { titel }), id: t.id, toast: tx("ongedaan.mijnDagWeg", { titel }) });
  };
  const dropOnPlan = (e: React.DragEvent, before: string | null) => {
    const dragged = e.dataTransfer.getData(PLAN_DRAG);
    e.preventDefault();
    e.stopPropagation();
    setDropBefore(undefined);
    setDragging(null);
    const t = tasks.find((x) => x.id === dragged);
    if (t && dragged !== before) planIt(t, before);
  };
  // Eén telregel voor strook en vak (MW-15): wat op Mijn dag staat, telt in dat vak en niet nog eens als te laat.
  const counts = useMemo(() => myWorkCounts(tasks, today, planIds), [tasks, today, planIds]);
  // Eén ongelezen-teller (F7): hetzelfde getal als de bel en Inbox in de zijbalk, en het loopt mee als je iets leest.
  const unreadNow = useUnreadCount(unread);
  const doneToday = useMemo(() => finished.filter((t) => t.finishedDay === today), [finished, today]);
  /** De lijst bij de gekozen weergave en het filter (Alles, Items, To-do's). */
  const finishedShown = useMemo(() => {
    return (view === "today" ? doneToday : finished).filter(inFilter);
  }, [view, doneToday, finished, inFilter]);
  const finishedList = view === "today" ? doneToday : finished;
  const filterCounts = view === "open"
    ? { all: counts.items + counts.todos, item: counts.items, todo: counts.todos }
    : { all: finishedList.length, item: finishedList.filter((t) => t.kind === "item").length, todo: finishedList.filter((t) => t.kind === "todo").length };

  /** Per lijst hoeveel er staat; telt wat je na het kiezen ziet (een subtaak zonder datum zit onder zijn hoofdtaak). */
  const listCounts = useMemo(() => {
    const n = new Map<string, number>();
    if (view === "open") for (const l of lists) n.set(l.id, myWorkCounts(tasks.filter((t) => t.listId === l.id), today).todos);
    else for (const t of finishedList) if (t.listId) n.set(t.listId, (n.get(t.listId) ?? 0) + 1);
    return n;
  }, [view, lists, tasks, today, finishedList]);

  // R38: bij een item eerst vragen als afvinken ook anderen raakt, er subitems open staan of het bord meer statussen
  // voor klaar heeft (zoals Live en Volledig afgerond). In hetzelfde blok: annuleren (Geannuleerd) of archiveren.
  const [confirming, setConfirming] = useState<{ id: string; message: string | null; choices: FinishChoices } | null>(null);
  const askFinish = async (t: Task, always: boolean) => {
    const check = await completionCheck(t.id).catch(() => null);
    const c = check?.choices;
    const worth = c && (c.done.length || c.closed.length || c.archive);
    if (check && c && (check.message || c.done.length > 1 || (always && worth))) setConfirming({ id: t.id, message: check.message, choices: c });
    else if (always && !worth) showToast(tx("afvinken.geenKeuzes"), { error: true });
    else void complete(t);
  };
  const tryComplete = (t: Task) => (t.kind === "item" ? askFinish(t, false) : complete(t));

  /** Afvinken; met `option` een gekozen klaar-status, of een gesloten status zoals Geannuleerd. */
  const complete = async (t: Task, option?: { id: string; name: string; closed?: boolean }) => {
    setConfirming(null);
    setTasks((cur) => cur.filter((x) => x.id !== t.id));
    const titel = t.title || "Naamloos";
    try {
      const a = await attempt({ key: `done:${t.id}`, label: `${titel} afvinken`, run: () => completeNoteTask(t.id, option?.id) });
      if (a.queued) {
        showToast(tx("verbinding.afgevinktOffline", { titel }));
        return;
      }
      const r = a.result;
      const text = option?.closed ? tx("afvinken.gezet", { titel, status: option.name }) : r.next ? `"${titel}" afgevinkt; de volgende keer staat klaar` : `"${titel}" afgevinkt`;
      offerUndo(text, {
        label: tx("ongedaan.afgevinkt", { titel }),
        scope: "mijn-werk",
        run: async () => {
          await undoCompleteNoteTask(t.id, r.undo);
          // Ook een open itempaneel en andere schermen tellen mee; Mijn werk laadt zelf opnieuw.
          announceRowsChanged();
          return { restored: 1, skipped: 0 };
        },
      });
    } catch {
      showToast("Afvinken is niet gelukt.", { error: true });
    }
    // Ook voor een open itempaneel: dat telt deze to-do mee als het een subtaak is. Ververst ook deze lijst.
    announceRowsChanged();
  };

  /** Afgerond werk weer openzetten; met Ongedaan maken is het weer klaar, met dezelfde status als eerst. */
  const heropen = async (t: Task) => {
    const titel = t.title || "Naamloos";
    setFinished((cur) => cur.filter((x) => x.id !== t.id));
    try {
      const { was } = await reopenTaskAction(t.id);
      offerUndo(tx("mijnWerk.isOpen", { titel }), {
        label: tx("mijnWerk.isOpen", { titel }),
        scope: "mijn-werk",
        run: async () => {
          await completeNoteTask(t.id, was ?? undefined);
          announceRowsChanged();
          return { restored: 1, skipped: 0 };
        },
      });
    } catch {
      showToast(tx("mijnWerk.openNietGelukt"), { error: true });
    }
    announceRowsChanged();
    void reloadFinished();
  };

  /**
   * Naar de archiefgroep van het bord (R21); met Ongedaan maken terug naar de groep waar het stond. De rij is meteen
   * weg (F6); lukt het niet, dan staat hij weer op zijn plek met "Niet opgeslagen · Opnieuw".
   */
  const archive = (t: Task) => {
    setConfirming(null);
    let at = -1;
    void opslaan({
      key: `row:${t.id}:archief`,
      apply: () => setTasks((cur) => {
        at = cur.findIndex((x) => x.id === t.id);
        return cur.filter((x) => x.id !== t.id);
      }),
      send: () => archiveRowAction(t.id),
      commit: (r) => {
        const titel = t.title || "Naamloos";
        offerUndo(tx("afvinken.gearchiveerd", { titel }), {
          label: tx("ongedaan.gearchiveerd", { titel }),
          scope: "mijn-werk",
          run: async () => {
            await unarchiveRowAction(t.id, r.previousGroupId);
            announceRowsChanged();
            return { restored: 1, skipped: 0, reload: true };
          },
        });
        reload();
      },
      revert: () => setTasks((cur) => {
        if (cur.some((x) => x.id === t.id)) return cur;
        const next = [...cur];
        next.splice(at < 0 ? next.length : Math.min(at, next.length), 0, t);
        return next;
      }),
    });
  };

  /**
   * De deadline verzetten (1.60), in het echte deadlineveld; met Ongedaan maken (knop en Ctrl+Z) terug naar de vorige
   * dag (of terug naar geen datum), als hij nog staat waar jij hem zette.
   */
  const reschedule = async (t: Task, day: string) => {
    const before = t.day;
    const titel = t.title || "Naamloos";
    setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, day } : x)));
    const r = await rescheduleMyWork(t.id, day).catch(() => null);
    if (!r?.ok) showToast(r?.error ?? tx("verzetten.nietGelukt"), { error: true });
    else {
      const text = tx("verzetten.gezet", { titel, dag: formatDay(day, { today, inZin: true }) });
      offerUndo(text, {
        label: tx("ongedaan.datum", { titel }),
        scope: "mijn-werk",
        run: async () => {
          const now = tasksRef.current.find((x) => x.id === t.id);
          if (now && now.day !== day) return { restored: 0, skipped: 1 };
          setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, day: before } : x)));
          const back = before ? await rescheduleMyWork(t.id, before) : await updateMyWork(t.id, { deadline: null });
          if (!back.ok) throw new Error(back.error);
          return { restored: 1, skipped: 0, reload: true };
        },
      });
    }
    reload();
  };

  /**
   * Prioriteit, herhalen, lijst, herinnering of geen datum: meteen op het scherm, daarna op de server, met Ongedaan
   * maken (knop en Ctrl+Z). Terugdraaien alleen als de waarde nog is wat jij erin zette.
   */
  const change = async (t: Task, patch: Partial<Task>, send: () => Promise<{ ok: boolean; error?: string } | null>, back: () => Promise<{ ok: boolean; error?: string }>, text: string) => {
    const keys = Object.keys(patch) as (keyof Task)[];
    const before = Object.fromEntries(keys.map((k) => [k, t[k]])) as Partial<Task>;
    const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
    if (keys.every((k) => same(before[k], patch[k]))) return;
    const zet = (p: Partial<Task>) => setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, ...p } : x)));
    zet(patch);
    const r = await send().catch(() => null);
    if (!r?.ok) showToast(r?.error ?? tx("mijnWerk.aanpassenMislukt"), { error: true });
    else {
      offerUndo(text, {
        label: tx("ongedaan.aangepast", { titel: t.title || "Naamloos" }),
        scope: "mijn-werk",
        run: async () => {
          const now = tasksRef.current.find((x) => x.id === t.id);
          if (now && keys.some((k) => !same(now[k], patch[k]))) return { restored: 0, skipped: 1 };
          zet(before);
          const b = await back();
          if (!b.ok) throw new Error(b.error);
          announceRowsChanged();
          return { restored: 1, skipped: 0 };
        },
      });
    }
    // Ook een open itempaneel leest de nieuwe waarde; Mijn werk laadt zelf opnieuw.
    announceRowsChanged();
  };
  const titelVan = (t: Task) => t.title || "Naamloos";
  const setPriority = (t: Task, p: Priority) =>
    change(t, { priority: p || undefined }, () => updateMyWork(t.id, { priority: p }), () => updateMyWork(t.id, { priority: t.priority ?? 0 }),
      p ? tx("mijnWerk.prioriteitGezet", { titel: titelVan(t), prioriteit: PRIORITY_NAMES[p].toLowerCase() }) : tx("mijnWerk.prioriteitWeg", { titel: titelVan(t) }));
  const setRepeat = (t: Task, rule: string | null) => {
    // Herhalen heeft een datum nodig; zonder datum begint het vandaag (net als op de server).
    const start = rule && !t.day ? { day: today } : {};
    return change(t, { repeat: rule ?? undefined, ...start }, () => updateMyWork(t.id, { repeat: rule }),
      () => updateMyWork(t.id, { repeat: t.repeat ?? null, ...(rule && !t.day ? { deadline: null } : {}) }),
      rule ? tx("mijnWerk.herhaaltNu", { titel: titelVan(t), hoe: repeatLabel(parseRepeat(rule)!, t.day ?? today).toLowerCase() }) : tx("mijnWerk.herhaaltNiet", { titel: titelVan(t) }));
  };
  const setReminder = (t: Task, at: string | null) =>
    change(t, { reminder: at ?? undefined }, () => setReminderAction(t.id, at), () => setReminderAction(t.id, t.reminder ?? null),
      at ? metVervangt(tx("item.herinneringBevestigd", { wanneer: reminderLabel(at, today).toLowerCase() }), [t.reminder], at, today) : tx("mijnWerk.herinneringWeg", { titel: titelVan(t) }));
  const setTodoList = (t: Task, l: TaskList) =>
    change(t, { listId: l.id, listName: l.name, listColor: l.color }, () => updateMyWork(t.id, { list: l.id }), () => updateMyWork(t.id, { list: t.listId ?? "postvak in" }),
      tx("mijnWerk.inLijst", { titel: titelVan(t), lijst: l.name }));
  const clearDay = (t: Task) =>
    change(t, { day: null, time: null }, () => updateMyWork(t.id, { deadline: null }),
      () => updateMyWork(t.id, { deadline: t.time ? `${t.day}T${t.time}` : t.day, ...(!t.listId && t.source === "notes" ? { list: "postvak in" } : {}) }),
      tx("mijnWerk.datumWeg", { titel: titelVan(t) }));

  /** Later voor mij: een herinnering, alleen voor jou. Stond er al een, dan vervangt deze hem; dat staat er dan bij. */
  const remindLater = (t: Task, day: string) => {
    const at = laterOp(day);
    if (t.reminder === at) return showToast(tx("dagstart.laterStaatAl", { dag: formatDay(day, { today, inZin: true }) }));
    const text = tx(t.kind === "item" ? "dagstart.laterGezet" : "dagstart.laterGezetTodo", { titel: titelVan(t), dag: formatDay(day, { today, inZin: true }) });
    return change(t, { reminder: at }, () => setReminderAction(t.id, at), () => setReminderAction(t.id, t.reminder ?? null), metVervangt(text, [t.reminder], at, today));
  };
  /**
   * Later (L, vegen en de snelle rij): een item op een bord geeft alleen jou een herinnering, de teamdeadline verzet je
   * met D of Verzetten (4.2). Een eigen to-do gaat naar die dag; `ookVerder` geldt ook als hij al een latere datum heeft
   * (je koos zelf die dag). Anders blijft die datum staan en krijg je een herinnering.
   */
  const naarLater = (t: Task, day: string, ookVerder = false) =>
    t.kind === "item" || (!ookVerder && t.day && t.day > today) ? remindLater(t, day) : reschedule(t, day);
  /** Parkeren hoort bij Dagstart (Labs): een eigen to-do die niet herhaalt. */
  const kanParkeren = (t: Task) => lab && t.kind === "todo" && t.canEdit && !t.repeat && !t.parentId;
  /** Parkeren: geen datum meer, en op die dag terug. Alleen bij je eigen to-do's, en nooit vanzelf. */
  const park = (t: Task, day: string) => {
    const at = laterOp(day);
    const both = async (deadline: string | null, reminder: string | null, list?: string) => {
      const r = t.day ? await updateMyWork(t.id, { deadline, ...(list ? { list } : {}) }) : { ok: true as const };
      return r.ok ? setReminderAction(t.id, reminder) : r;
    };
    if (planIds.includes(t.id)) savePlan(removeFromPlan(planIds, t.id));
    return change(t, { day: null, time: null, reminder: at }, () => both(null, at),
      () => both(t.time ? `${t.day}T${t.time}` : t.day, t.reminder ?? null, !t.listId && t.source === "notes" ? "postvak in" : undefined),
      metVervangt(tx("dagstart.geparkeerd", { titel: titelVan(t), dag: formatDay(day, { today, inZin: true }) }), [t.reminder], at, today));
  };
  /**
   * Iets met meer to-do's tegelijk: meteen op het scherm, daarna op de server, en als één stap terug te draaien. Wat je
   * intussen anders zette, blijft staan (`nog`).
   */
  const samen = async (list: Task[], w: { patch: Partial<Task> | null; send: () => Promise<string[]>; tekst: (n: number) => string; label: (n: number) => string; back: (ids: string[]) => Promise<string[]>; nog: (t: Task | undefined) => boolean; fout: string }) => {
    const ids = new Set(list.map((t) => t.id));
    setTasks((cur) => (w.patch ? cur.map((x) => (ids.has(x.id) ? { ...x, ...w.patch } : x)) : cur.filter((x) => !ids.has(x.id))));
    const gelukt = await w.send().catch(() => [] as string[]);
    announceRowsChanged();
    if (!gelukt.length) return void showToast(w.fout, { error: true });
    const n = gelukt.length;
    offerUndo(w.tekst(n) + (n < list.length ? ` ${tx("teLaat.nietAlles", { n: list.length - n })}` : ""), {
      label: w.label(n),
      scope: "mijn-werk",
      run: async () => {
        const terug = await w.back(gelukt.filter((id) => w.nog(tasksRef.current.find((x) => x.id === id))));
        announceRowsChanged();
        return { restored: terug.length, skipped: n - terug.length };
      },
    });
  };
  const elk = async (ids: string[], fn: (id: string) => Promise<unknown>) => {
    const uit = await Promise.all(ids.map((id) => fn(id).then(() => id, () => null)));
    return uit.filter((x): x is string => x !== null);
  };
  /** De drie knoppen bij "3 nieuw zonder datum" (MW-11): alleen eigen to-do's, en alleen die nieuwe. */
  const planSamen = (list: Task[], day: string) => list.length === 1 ? void reschedule(list[0]!, day) : void samen(list, {
    patch: { day },
    send: async () => (await moveMyWork(list.map((t) => ({ id: t.id, day })))).moved,
    tekst: (n) => tx("verzetten.gezetMeer", { n, dag: formatDay(day, { today, inZin: true }) }),
    label: () => tx("ongedaan.teLaat"),
    nog: (t) => !t || t.day === day,
    back: (ids) => elk(ids, async (id) => {
      const t = list.find((x) => x.id === id)!;
      const r = await updateMyWork(id, { deadline: null, ...(!t.listId && t.source === "notes" ? { list: "postvak in" } : {}) });
      if (!r.ok) throw new Error(r.error);
    }),
    fout: tx("verzetten.nietGelukt"),
  });
  const parkeerSamen = (list: Task[], day: string) => {
    if (list.length === 1) return void park(list[0]!, day);
    const at = laterOp(day);
    const vorige = new Map(list.map((t) => [t.id, t.reminder ?? null]));
    void samen(list, {
      patch: { reminder: at },
      send: async () => (await remindMyWork(list.map((t) => ({ id: t.id, at })))).set,
      tekst: (n) => metVervangt(tx("dagstart.geparkeerdMeer", { n, dag: formatDay(day, { today, inZin: true }) }), [...vorige.values()], at, today),
      label: () => tx("ongedaan.herinneringen"),
      nog: (t) => !t || t.reminder === at,
      back: async (ids) => (await remindMyWork(ids.map((id) => ({ id, at: vorige.get(id) ?? null })))).set,
      fout: tx("mijnWerk.aanpassenMislukt"),
    });
  };
  const wegSamen = (list: Task[]) => list.length === 1 ? void weg(list[0]!) : void samen(list, {
    patch: null,
    send: () => elk(list.map((t) => t.id), deleteDatabaseRow),
    tekst: (n) => tx("dagstart.wegGezetMeer", { n }),
    label: (n) => tx("dagstart.wegTerugMeer", { n }),
    nog: () => true,
    back: (ids) => elk(ids, restoreDatabaseRow),
    fout: tx("dagstart.wegFout"),
  });
  /** Een eigen to-do weg (Doorlopen, zonder datum): naar de prullenbak, en met Ongedaan maken terug. */
  const weg = async (t: Task) => {
    const titel = titelVan(t);
    const plek = tasksRef.current.findIndex((x) => x.id === t.id);
    setTasks((cur) => cur.filter((x) => x.id !== t.id));
    if (!(await deleteDatabaseRow(t.id).then(() => true, () => false))) {
      setTasks((cur) => (cur.some((x) => x.id === t.id) ? cur : cur.toSpliced(Math.max(0, plek), 0, t)));
      return void showToast(tx("dagstart.wegFout"), { error: true });
    }
    announceRowsChanged();
    offerUndo(tx("dagstart.wegGezet", { titel }), {
      label: tx("dagstart.wegTerug", { titel }),
      scope: "mijn-werk",
      run: async () => {
        await restoreDatabaseRow(t.id);
        announceRowsChanged();
        return { restored: 1, skipped: 0 };
      },
    });
  };
  /** Alles wat te laat is naar vandaag (MW-11), als één stap terug te draaien. */
  const moveLate = async (list: Task[]) => {
    const ids = new Set(list.map((t) => t.id));
    const vorige = new Map(list.map((t) => [t.id, t.day!]));
    setTasks((cur) => cur.map((x) => (ids.has(x.id) ? { ...x, day: today } : x)));
    const r = await moveMyWork(list.map((t) => ({ id: t.id, day: today }))).catch(() => null);
    const n = r?.moved.length ?? 0;
    if (!n) showToast(tx("verzetten.nietGelukt"), { error: true });
    else {
      const niet = list.length - n;
      offerUndo((n === 1 ? tx("teLaat.verzetEen") : tx("teLaat.verzet", { n })) + (niet ? ` ${tx("teLaat.nietAlles", { n: niet })}` : ""), {
        label: tx("ongedaan.teLaat"),
        scope: "mijn-werk",
        run: async () => {
          const terug = r!.moved.filter((id) => (tasksRef.current.find((x) => x.id === id)?.day ?? today) === today);
          const b = await moveMyWork(terug.map((id) => ({ id, day: vorige.get(id)! })));
          announceRowsChanged();
          return { restored: b.moved.length, skipped: n - b.moved.length };
        },
      });
    }
    announceRowsChanged();
  };
  const remindLate = async (list: Task[]) => {
    const day = addDays(today, 1);
    const at = laterOp(day);
    const vorige = new Map(list.map((t) => [t.id, t.reminder ?? null]));
    setTasks((cur) => cur.map((x) => (vorige.has(x.id) ? { ...x, reminder: at } : x)));
    const r = await remindMyWork(list.map((t) => ({ id: t.id, at }))).catch(() => null);
    if (!r?.set.length) showToast(tx("mijnWerk.aanpassenMislukt"), { error: true });
    else offerUndo(metVervangt(tx("teLaat.herinnerd", { dag: formatDay(day, { today, inZin: true }) }), r.set.map((id) => vorige.get(id)), at, today), {
      label: tx("ongedaan.herinneringen"),
      scope: "mijn-werk",
      run: async () => {
        const terug = r.set.filter((id) => (tasksRef.current.find((x) => x.id === id)?.reminder ?? at) === at);
        const b = await remindMyWork(terug.map((id) => ({ id, at: vorige.get(id) ?? null })));
        return { restored: b.set.length, skipped: r.set.length - b.set.length, reload: true };
      },
    });
    reload();
  };

  // Vegen op een telefoon (Labs): rechts klaar, links later. Bij een item op een bord is later alleen voor jou.
  useVegen(lijstRef, {
    aan: useLab("mobiel-duim"),
    rij: "li.mw-row",
    menu: ":scope > .rij-acties .mw-menu",
    actie: (rij, richting) => {
      const taak = tasksRef.current.find((x) => x.id === rij.dataset.row);
      if (!taak || view !== "open" || taak.id.startsWith(TEMP)) return null;
      if (richting === "rechts") return taak.canEdit ? { label: tx("vegen.klaar"), run: () => void tryComplete(taak) } : null;
      // Een item op een bord, of een to-do die al later staat: een herinnering, en de datum blijft zoals hij is.
      if (taak.kind === "item" || (taak.day && taak.day > today)) return { label: tx("vegen.herinner"), run: () => void remindLater(taak, addDays(today, 1)) };
      return taak.canEdit ? { label: tx("vegen.morgen"), run: () => void reschedule(taak, addDays(today, 1)) } : null;
    },
  });

  // --- Takenlijsten: nieuw, naam, kleur en verwijderen, met Ongedaan maken. ---
  const saveList = async (input: { id?: string; name?: string; color?: TaskList["color"] }): Promise<TaskList | null> => {
    const before = lists.find((l) => l.id === input.id);
    if (before) setLists((cur) => cur.map((l) => (l.id === input.id ? { ...l, ...(input.name ? { name: input.name } : {}), ...(input.color ? { color: input.color } : {}) } : l)));
    const r = await saveTaskListAction(input).catch(() => null);
    if (!r?.ok) {
      if (before) setLists((cur) => cur.map((l) => (l.id === before.id ? before : l)));
      showToast(r?.error ?? tx("takenlijst.mislukt"), { error: true });
      return null;
    }
    setLists(r.lists);
    if (before) {
      announceRowsChanged();
      rememberUndo({
        label: tx("ongedaan.lijst", { naam: before.name }),
        scope: "mijn-werk",
        run: async () => {
          const back = await saveTaskListAction({ id: before.id, ...(input.name ? { name: before.name } : {}), ...(input.color ? { color: before.color } : {}) });
          if (!back.ok) throw new Error(back.error);
          setLists(back.lists);
          return { restored: 1, skipped: 0, reload: true };
        },
      });
    }
    return r.lists.find((l) => l.id === r.id) ?? null;
  };
  const deleteList = async (l: TaskList) => {
    const r = await deleteTaskListAction(l.id).catch(() => null);
    if (!r?.ok) return showToast(r?.error ?? tx("takenlijst.mislukt"), { error: true });
    setLists(r.lists);
    if (gevraagd === l.id) pickList(null);
    announceRowsChanged();
    const n = r.undo.rows.length;
    offerUndo(n ? tx("takenlijst.verwijderdMet", { naam: l.name, lijst: r.to.name }) : tx("takenlijst.verwijderd", { naam: l.name }), {
      label: tx("ongedaan.lijstWeg", { naam: l.name }),
      scope: "mijn-werk",
      run: async () => {
        const back = await restoreTaskListAction(r.undo);
        if (!back.ok) throw new Error(back.error);
        setLists(back.lists);
        return { restored: 1, skipped: 0, reload: true };
      },
    });
  };
  /** Een nieuwe lijst vanuit het menu van een to-do: maken en hem er meteen in zetten. */
  const newListFor = async (t: Task, name: string) => {
    const l = lists.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? (await saveList({ name }));
    if (l) await setTodoList(t, l);
  };

  const rename = async (t: Task, value: string) => {
    setEditing(null);
    const title = value.trim();
    if (!title || title === t.title) return;
    const before = t.title;
    setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, title } : x)));
    const r = await renameMyWork(t.id, title).catch(() => null);
    if (!r?.ok) showToast(r?.error ?? tx("mijnWerk.naamNietGelukt"), { error: true });
    else if (before.trim()) {
      // MW-9: naam aanpassen is nu ook terug te draaien (alleen als de naam nog is wat jij erin zette).
      offerUndo(tx("ongedaan.naamGezet"), {
        label: tx("ongedaan.naam"),
        scope: "mijn-werk",
        run: async () => {
          const now = tasksRef.current.find((x) => x.id === t.id);
          if (now && now.title !== title) return { restored: 0, skipped: 1 };
          setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, title: before } : x)));
          const back = await renameMyWork(t.id, before);
          if (!back.ok) throw new Error(back.error);
          announceRowsChanged();
          return { restored: 1, skipped: 0 };
        },
      });
    }
    reload();
  };

  /** Een to-do bij een item zetten of eraf halen; met Ongedaan maken (knop en Ctrl+Z) terug naar hoe het was. */
  const link = async (t: Task, item: { id: string; title: string } | null) => {
    const before = t.forItemId ? { id: t.forItemId, title: t.forItemTitle ?? "" } : null;
    setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, forItemId: item?.id ?? null, forItemTitle: item?.title ?? null } : x)));
    const r = await setTodoItem(t.id, item?.id ?? null).catch(() => null);
    if (!r?.ok) {
      showToast(r?.error ?? tx("bijItem.nietGelukt"), { error: true });
    } else {
      const titel = t.title || "Naamloos";
      offerUndo(item ? tx("bijItem.gezet", { titel, item: item.title }) : tx("bijItem.losGemaakt", { titel }), {
        label: tx("ongedaan.bijItem", { titel }),
        scope: "mijn-werk",
        run: async () => {
          const now = tasksRef.current.find((x) => x.id === t.id);
          if (now && (now.forItemId ?? null) !== (item?.id ?? null)) return { restored: 0, skipped: 1 };
          setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, forItemId: before?.id ?? null, forItemTitle: before?.title ?? null } : x)));
          const back = await setTodoItem(t.id, before?.id ?? null);
          if (!back.ok) throw new Error(back.error);
          return { restored: 1, skipped: 0, reload: true };
        },
      });
    }
    reload();
  };

  /**
   * Een to-do erbij (MW-1, MW-2, besluit 42). De rij staat er meteen, het vak waar hij landt klapt open en de rij licht
   * op; de server volgt. Zonder datumwoord (en met de chip) komt hij op Mijn dag. Mislukt het, dan verdwijnt de rij
   * weer, komt de tekst terug in het veld en staat er "Niet opgeslagen · Opnieuw".
   */
  /** Eén regel (Labs): een item op een bord. In Mijn werk zie je het alleen als jij erbij staat; de melding brengt je er altijd heen. */
  const addItem = async (regel: Regel, bord: RegelBord, terug: Terug) => {
    const r = await maakRegelItemAction(itemOpdracht(regel, bord)).catch(() => null);
    if (!r?.ok) {
      terug.herstel();
      showToast(r?.error ? `${tx("invoer.nietOpgeslagen")}: ${r.error}` : tx("invoer.nietOpgeslagen"), {
        error: true,
        actions: [{ label: tx("invoer.opnieuw"), run: () => { terug.haalWeg(); void addItem(regel, bord, terug); } }],
      });
      return;
    }
    setFresh(r.id);
    reload(false);
    offerUndo(tx("eenRegel.gemaakt", { bord: r.boardTitle }), {
      label: tx("eenRegel.weggehaald", { titel: r.title }),
      scope: "mijn-werk",
      run: async () => {
        setTasks((cur) => cur.filter((x) => x.id !== r.id));
        const weg = await undoQuickAddMyWork(r.id);
        if (!weg.ok) throw new Error(weg.error);
        reload(false);
        return { restored: 1, skipped: 0 };
      },
    }, { actions: [{ label: tx("invoer.openen"), run: () => openItem(r.id) }] });
  };

  /** Een geplakte lijst: elke regel een to-do op Mijn dag, letterlijk, en samen één stap om terug te draaien. */
  const addMany = async (regels: string[]) => {
    const ids: string[] = [];
    let gepland = false;
    for (const titel of regels) {
      const r = await quickAddMyWork({ titel, deadline: null, prioriteit: null, herhaling: null }, undefined, false, { myDay: today, list: list?.id }).catch(() => null);
      if (!r?.ok) break;
      ids.push(r.id);
      gepland ||= r.planned;
      if (r.planned) setPlan((p) => ({ day: today, ids: placeInPlan(planIdsFor(p, today), r.id) }));
    }
    reload(false);
    if (!ids.length) return void showToast(tx("invoer.nietOpgeslagen"), { error: true, actions: [{ label: tx("invoer.opnieuw"), run: () => void addMany(regels) }] });
    const rest = regels.slice(ids.length);
    offerUndo(rest.length ? tx("eenRegel.plakDeels", { n: ids.length, totaal: regels.length }) : tx("eenRegel.plakGemaakt", { n: ids.length }), {
      label: tx("eenRegel.plakTerug", { n: ids.length }),
      scope: "mijn-werk",
      run: async () => {
        setTasks((cur) => cur.filter((x) => !ids.includes(x.id)));
        if (gepland) setPlan((p) => p && { ...p, ids: p.ids.filter((x) => !ids.includes(x)) });
        const weg = await Promise.all(ids.map((x) => undoQuickAddMyWork(x, today).catch(() => ({ ok: false as const }))));
        reload(false);
        const terug = weg.filter((x) => x.ok).length;
        return { restored: terug, skipped: ids.length - terug };
      },
    }, rest.length ? { actions: [{ label: tx("eenRegel.plakRest"), run: () => void addMany(rest) }] } : {});
  };

  const addTodo = async (regel: Regel, terug: Terug, under?: { id: string; title: string }) => {
    const temp = `${TEMP}${++tempSeq.current}`;
    const toPlan = regel.mijnDag && !under;
    const nieuw: Task = {
      id: temp, title: regel.titel, databaseId: "", databaseTitle: "", day: regel.dag, time: regel.tijd, statusName: null, statusColor: null,
      listName: list?.name ?? null, listColor: list?.color ?? null, ...(list ? { listId: list.id } : {}), ...(regel.prioriteit ? { priority: regel.prioriteit } : {}), own: true, source: "notes", canEdit: false, kind: "todo", statusGroup: null, groupName: null,
      parentId: null, parentTitle: null, forItemId: under?.id ?? null, forItemTitle: under?.title ?? null,
    };
    setTasks((cur) => [...cur, nieuw]);
    if (toPlan) setPlan((p) => ({ day: today, ids: placeInPlan(planIdsFor(p, today), temp) }));
    // Het vak waar hij landt: Mijn dag, zijn dag, of het vak van het item waar hij onder staat.
    const key = toPlan ? "plan" : sectionOf(temp, [...tasks, nieuw], today, planIds);
    if (key) setOpen((o) => ({ ...o, [key]: true }));
    if (filter === "item") setFilter("all");
    setFresh(temp);
    adding.current++;
    const request = beginTasks();
    const result = await quickAddMyWork(opdrachtVan(regel), under?.id, !hasPending(), { myDay: toPlan ? today : null, list: list?.id }).catch(() => null);
    adding.current--;
    if (!result?.ok) {
      setTasks((cur) => cur.filter((x) => x.id !== temp));
      if (toPlan) setPlan((p) => p && { ...p, ids: p.ids.filter((x) => x !== temp) });
      // De tekst terug in het veld, met de chips die je had. Typte je al door, dan blijft dat staan en bewaart Opnieuw deze.
      terug.herstel();
      showToast(result?.error ? `${tx("invoer.nietOpgeslagen")}: ${result.error}` : tx("invoer.nietOpgeslagen"), {
        error: true,
        actions: [{ label: tx("invoer.opnieuw"), run: () => { terug.haalWeg(); void addTodo(regel, terug, under); } }],
      });
      return;
    }
    const id = result.id;
    zelfGemaakt.current.add(id);
    setPlan((p) => p && { ...p, ids: result.planned ? p.ids.map((x) => (x === temp ? id : x)) : p.ids.filter((x) => x !== temp) });
    setFresh((f) => (f === temp ? id : f));
    const applied = Boolean(result.tasks) && !hasPending() && adding.current === 0 && request.apply(result.tasks);
    if (applied) setOnlineAgain();
    else {
      setTasks((cur) => cur.map((x) => (x.id === temp ? { ...x, id, canEdit: true } : x)));
      if (adding.current === 0) reload(false);
    }
    // Kon hij niet in de gekozen lijst (een oudere To Do), laat dan alles zien: hij mag niet onzichtbaar landen.
    if (list && !result.listed) pickList(null);
    const where = waarTekst({ deadline: result.deadline, mijnDag: result.planned, item: under ? under.title : null }, today);
    // Ongedaan maken van een nieuwe to-do (knop en Ctrl+Z): echt weg, ook van Mijn dag.
    offerUndo(where, {
      label: tx("invoer.weggehaald", { titel: result.title || "Naamloos" }),
      scope: "mijn-werk",
      run: async () => {
        setTasks((cur) => cur.filter((x) => x.id !== id));
        if (result.planned) setPlan((p) => p && { ...p, ids: p.ids.filter((x) => x !== id) });
        const r = await undoQuickAddMyWork(id, result.planned ? today : undefined);
        if (!r.ok) throw new Error(r.error);
        return { restored: 1, skipped: 0, reload: true };
      },
    }, { actions: [{ label: tx("invoer.openen"), run: () => openItem(id) }] });
  };

  // De nieuwe rij in beeld en kort laten oplichten.
  useEffect(() => {
    if (!fresh) return;
    document.querySelector(`[data-row="${CSS.escape(fresh)}"]`)?.scrollIntoView({ block: "nearest" });
    const timer = setTimeout(() => setFresh(null), 2400);
    return () => clearTimeout(timer);
  }, [fresh]);

  const startAdding = (itemId: string) => {
    setFolded((f) => {
      const next = new Set(f);
      next.delete(itemId);
      return next;
    });
    setAddingUnder(itemId);
  };

  const toggleFold = (itemId: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });

  /** Jouw to-do's onder een item (of onder een kopje voor een item dat niet aan jou is toegewezen). */
  const nested = (itemId: string, itemTitle: string, todos: Task[]) => {
    const isAdding = addingUnder === itemId;
    if (!todos.length && !isAdding) return null;
    if (folded.has(itemId) && !isAdding) return null;
    return (
      <ul className="mw-sub rij-onder" aria-label={itemTitle}>
        {todos.map((t) => row(t, true))}
        {isAdding && (
          <li className="rij mw-row mw-subadd is-nested">
            <Plus aria-hidden />
            <Invoerregel
              autoFocus
              key={itemId}
              data-sub-add={itemId}
              plek={{ vandaag: today }}
              // Meteen leeg, zodat je de volgende kunt typen; de server volgt.
              onSubmit={(regel, terug) => void addTodo(regel, terug, { id: itemId, title: itemTitle })}
              onKeyDown={(e) => e.key === "Escape" && setAddingUnder(null)}
              onBlur={(e) => {
                const li = e.currentTarget.closest("li");
                if (!e.currentTarget.value.trim() && !li?.contains(e.relatedTarget)) setAddingUnder(null);
              }}
              placeholder={tx("mijnWerk.todoBijItem", { item: itemTitle || "Naamloos" })}
              aria-label={tx("mijnWerk.todoBijItem", { item: itemTitle || "Naamloos" })}
            />
          </li>
        )}
      </ul>
    );
  };

  const foldButton = (itemId: string, count: number) =>
    count > 0 && (
      <button type="button" className="mw-fold" aria-expanded={!folded.has(itemId)} onClick={() => toggleFold(itemId)}>
        {folded.has(itemId) ? <ChevronRight aria-hidden /> : <ChevronDown aria-hidden />}
        {count === 1 ? tx("mijnWerk.todoOnder") : tx("mijnWerk.todosOnder", { n: count })}
      </button>
    );

  const addButton = (itemId: string, title: string) => (
    <button type="button" className="icon-btn mw-add-todo" title={`${tx("mijnWerk.todoErbij")}. ${tx("mijnWerk.todoErbijUitleg")}`} aria-label={`${tx("mijnWerk.todoErbij")}: ${title || "Naamloos"}`} onClick={() => startAdding(itemId)}>
      <Plus aria-hidden />
    </button>
  );

  /** De vraag bij afvinken, in de rij of (tijdens Doorlopen) op de kaart. */
  const finishPanel = (t: Task) => confirming?.id === t.id ? (
    <FinishPanel
      title={t.title || "Naamloos"}
      message={confirming.message}
      choices={confirming.choices}
      onDone={(o) => void complete(t, o ?? undefined)}
      onClose={(o) => void complete(t, { ...o, closed: true })}
      onArchive={() => void archive(t)}
      onCancel={() => setConfirming(null)}
    />
  ) : null;

  const row = (t: Task, isNested = false, under: Task[] = [], subtasks = 0, inPlan = false, defer = false) => {
    // Nog onderweg naar de server: de rij staat er, maar menu, datum en slepen komen pas als hij is opgeslagen.
    const temp = t.id.startsWith(TEMP);
    const day = dagInfo(t.day, { today, time: t.time });
    return (
    <WorkRow
      key={t.id}
      defer={defer}
      data-row={t.id}
      aria-busy={temp || undefined}
      className={`rij mw-row kind-${t.kind}` + (isNested ? " is-nested" : "") + (inPlan && dropBefore === t.id ? " mw-drop-before" : "") + (dragging === t.id ? " is-dragging" : "") + (fresh === t.id ? " is-new" : "")}
      onDragOver={inPlan ? (e) => {
        if (!e.dataTransfer.types.includes(PLAN_DRAG)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropBefore(t.id);
      } : undefined}
      onDrop={inPlan ? (e) => dropOnPlan(e, t.id) : undefined}
    >
      {(shown) => { const ready = shown && !temp; return <>
        {!isNested && (
          <span
            className="mw-grip"
            draggable={!temp}
            title={inPlan ? tx("mijnDag.sleepVolgorde") : tx("mijnDag.sleepNaar")}
            onDragStart={(e) => {
              e.dataTransfer.setData(PLAN_DRAG, t.id);
              e.dataTransfer.effectAllowed = "move";
              setDragging(t.id);
            }}
            onDragEnd={() => {
              setDragging(null);
              setDropBefore(undefined);
            }}
          >
            {ready && <GripVertical aria-hidden />}
          </span>
        )}
        <button
          type="button"
          className={"tt-check rij-vink" + (t.kind === "item" ? " square" : "") + (t.priority ? ` p-${t.priority}` : "")}
          aria-label={`${t.title || "Naamloos"} afvinken`}
          disabled={!t.canEdit}
          title={temp ? tx("invoer.bezig") : t.canEdit ? metToets(tx(t.kind === "item" ? "lijstToetsen.afvinkenItem" : "lijstToetsen.afvinken"), "lijst.afhandelen", mac) : tx("lijstToetsen.magNiet")}
          onClick={() => void tryComplete(t)}
        >
          {ready && <Check aria-hidden />}
        </button>
        <div className="mw-main rij-hoofd">
          {editing === t.id ? (
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              className="mw-title-input"
              autoFocus
              defaultValue={t.title}
              aria-label={tx("mijnWerk.naamVan", { titel: t.title || "Naamloos" })}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                // Enter bewaart via blur (zo wordt er maar één keer opgeslagen); Escape laat de oude naam staan.
                if (e.key === "Escape") e.currentTarget.dataset.cancel = "1";
                if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
              }}
              onBlur={(e) => (e.currentTarget.dataset.cancel ? setEditing(null) : void rename(t, e.currentTarget.value))}
            />
          ) : temp ? (
            <span className="mw-title">{t.title}</span>
          ) : (
            <ItemLink id={t.id} className="mw-title">{t.title || "Naamloos"}</ItemLink>
          )}
          {!!t.waitingItems?.length && <WaitingItems task={t} />}
          {(!isNested || t.reminder || t.priority || t.repeat) && (
            <div className="mw-meta">
              {!isNested && t.parentTitle && (
                <span className="mw-parent"><CornerDownRight aria-hidden /> {t.parentTitle}</span>
              )}
              {!isNested && t.kind === "todo" && t.forItemId && (
                <ItemLink id={t.forItemId} className="mw-parent mw-for-item"><CornerDownRight aria-hidden /> {t.forItemTitle}</ItemLink>
              )}
              {t.kind === "item" && <span className="muted">{t.databaseTitle}{t.groupName ? ` · ${t.groupName}` : ""}</span>}
              {!isNested && t.kind === "todo" && t.listName && <span className={`chip c-${t.listColor ?? "gray"}`}>{t.listName}</span>}
              {!!t.priority && <span className="mw-sign" title={tx("mijnWerk.prioriteitIs", { prioriteit: PRIORITY_NAMES[t.priority].toLowerCase() })}><Flag className={`tt-flag p-${t.priority}`} aria-label={tx("mijnWerk.prioriteitIs", { prioriteit: PRIORITY_NAMES[t.priority].toLowerCase() })} /></span>}
              {t.repeat && <span className="mw-sign" title={tx("notities.herhaalt")}><RepeatIcon aria-hidden /> {repeatLabel(parseRepeat(t.repeat)!, t.day)}</span>}
              {dayStart?.questions[t.id] && <span className="mw-sign mw-wacht" title={tx("dagstart.wachtUitleg", { naam: dayStart.questions[t.id]!.author })}><MessageCircleQuestion aria-hidden /> {tx("dagstart.wacht")}</span>}
              {lab && backSince(t, today) ? <span className="mw-sign"><MoonStar aria-hidden /> {tx("dagstart.terug", { dag: formatDay(backSince(t, today)!, { today, inZin: true }) })}</span>
              : t.reminder && <span className="mw-sign" title={tx("item.herinneringOp", { wanneer: reminderLabel(t.reminder, today) })}><Bell aria-hidden /> {tx("mijnWerk.herinneringKort", { wanneer: herinneringKort(t.reminder, today) })}</span>}
              {t.kind === "item" && foldButton(t.id, under.length)}
              {subtasks > 0 && (
                // Het itempaneel toont de subtaken (#51): daar vink je ze af en zet je er een bij.
                <ItemLink id={t.id} className="mw-parent mw-for-item">
                  <ListChecks aria-hidden /> {subtasks === 1 ? tx("mijnWerk.subtaak") : tx("mijnWerk.subtaken", { n: subtasks })}
                </ItemLink>
              )}
            </div>
          )}
        </div>
        {t.kind === "item" && (t.statusName ? <span className={`chip rij-status c-${t.statusColor ?? "gray"}`}>{t.statusName}</span> : <span className="chip rij-status c-gray mw-nostatus">{tx("mijnWerk.geenStatus")}</span>)}
        {/* Klaar of nog niet opgebouwd: dezelfde maat en plek (MW-6), alleen de klare rij is een knop. */}
        {ready && t.canEdit ? (
          <DeadlinePicker
            label={`${tx("verzetten.titel")}: ${t.title || "Naamloos"}`}
            triggerClassName={t.day ? `${dayClass(day)} mw-day mw-day-btn` : "icon-btn mw-day-add rij-datum-plek"}
            trigger={t.day ? day?.text : <CalendarPlus aria-label={tx("verzetten.toevoegen")} />}
            current={t.day}
            today={today}
            note={t.kind === "item" ? tx("verzetten.teamUitleg") : undefined}
            onPick={(day) => void reschedule(t, day)}
            onClear={t.kind === "todo" && t.day && !t.repeat ? () => void clearDay(t) : undefined}
          />
        ) : (
          day && <span className={`${dayClass(day)} mw-day`}>{day.text}</span>
        )}
        <div className="rij-acties">{ready && <>
          {t.kind === "item" && addButton(t.id, t.title)}
          {!inPlan && (
            <button type="button" className="icon-btn mw-plan-btn" title={metToets(tx("mijnDag.zetten"), "lijst.mijnDag", mac)} aria-label={`${tx("mijnDag.zetten")}: ${t.title || "Naamloos"}`} onClick={() => planIt(t)}>
              <Sun aria-hidden />
            </button>
          )}
          <RowMenu
            task={t}
            plan={{
              planned: planIds.includes(t.id),
              first: planIds[0] === t.id,
              last: planIds[planIds.length - 1] === t.id,
              onPlan: () => planIt(t),
              onUnplan: () => unplan(t),
              onNudge: (dir) => changePlan(nudgeInPlan(planIds, t.id, dir), { label: tx("ongedaan.mijnDag"), id: t.id }),
            }}
            onLater={(day) => void naarLater(t, day, true)}
            begin={parkeer === t.id ? "park" : null}
            onDicht={() => setParkeer(null)}
            onFinish={() => void askFinish(t, true)}
            onRename={() => setEditing(t.id)}
            onAddTodo={() => startAdding(t.id)}
            onLink={(item) => void link(t, item)}
            today={today}
            lists={lists}
            onPriority={(p) => void setPriority(t, p)}
            onRepeat={(rule) => void setRepeat(t, rule)}
            onReminder={(at) => void setReminder(t, at)}
            onList={(l) => void setTodoList(t, l)}
            onNewList={(name) => void newListFor(t, name)}
            onPark={kanParkeren(t) ? (day) => void park(t, day) : undefined}
          />
        </>}</div>
        {!walk && finishPanel(t)}
        {t.kind === "item" && nested(t.id, t.title, under)}
      </>; }}
    </WorkRow>
    );
  };

  // --- Toetsen (3.2, MW-10): dezelfde lijsttoetsen als in Notities en de Inbox, uit het commandoregister. ---------
  // Alles loopt via de functies hierboven, dus met dezelfde vraag bij items (R38) en met Ongedaan maken.
  useToetsScope("lijst");
  useToetsScope("mijn-werk");
  const lijst = useLijstFocus({ root: lijstRef, rij: RIJ, id: rijId });
  /** De taak in de regel met de focus. Actietoetsen werken alleen daar, nooit op een regel die je niet ziet. */
  const opFocus = (e?: KeyboardEvent) => {
    const rij = lijst.rijMetFocus();
    const taak = rij && !inVenster(e) ? tasks.find((x) => x.id === rij.dataset.row) : undefined;
    return rij && taak ? { rij, taak } : null;
  };
  const magNiet = () => showToast(tx("lijstToetsen.magNiet"), { error: true });
  const opRegel = { kan: () => Boolean(opFocus()) };
  useCommando("lijst.volgende", (e) => !inVenster(e) && lijst.stap(1));
  useCommando("lijst.vorige", (e) => !inVenster(e) && lijst.stap(-1));
  useCommando("lijst.openen", (e) => {
    const h = opFocus(e);
    // Dagstart: Enter zonder focus op iets neemt het voorstel over.
    if (!h && e && startEnter.current && (!document.activeElement || document.activeElement === document.body)) return startEnter.current();
    if (!h || !opRegelZelf(e, h.rij)) return false;
    openItem(h.taak.id);
  }, opRegel);
  useCommando("lijst.afhandelen", (e) => {
    const h = opFocus(e);
    // Spatie op een knop in de regel is voor die knop; E werkt overal in de regel.
    if (!h || (e?.key === " " && !opRegelZelf(e, h.rij))) return false;
    if (e?.repeat) return;
    if (!h.taak.canEdit) return magNiet();
    void tryComplete(h.taak);
  }, opRegel);
  useCommando("lijst.later", (e) => {
    const h = opFocus(e);
    if (!h) return false;
    if (e?.repeat) return;
    const t = h.taak;
    // Een herinnering is alleen voor jou: die mag ook bij een item dat je niet kunt aanpassen.
    if (t.kind === "todo" && !t.canEdit) return magNiet();
    if (t.day || !kanParkeren(t)) return void naarLater(t, addDays(today, 1));
    // Zonder datum valt er niets te verzetten: kies de dag waarop de to-do terugkomt.
    flushSync(() => setParkeer(t.id));
    h.rij.querySelector<HTMLElement>(":scope > .rij-acties .mw-menu")?.click();
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".popover .deadline-picker .menu-item")?.focus());
  }, opRegel);
  useCommando("lijst.deadline", (e) => {
    const h = opFocus(e);
    if (!h) return false;
    const knop = h.rij.querySelector<HTMLElement>(":scope > .mw-day-btn, :scope > .mw-day-add");
    if (!knop) return void (h.taak.canEdit || magNiet());
    knop.focus();
    knop.click();
    // De bestaande datumkiezer, met de focus op de eerste keuze; Esc brengt je terug naar de regel.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".popover .deadline-picker .menu-item:not(:disabled), .popover .deadline-picker input")?.focus());
  }, opRegel);
  useCommando("lijst.mijnDag", (e) => {
    const h = opFocus(e);
    if (!h) return false;
    if (e?.repeat) return;
    if (planIds.includes(h.taak.id)) unplan(h.taak);
    else planIt(h.taak);
  }, opRegel);
  useCommando("maak.vastleggen", () => {
    const naarVeld = () => lijstRef.current?.querySelector<HTMLInputElement>(".mw-add input")?.focus();
    if (viewRef.current === "open") return naarVeld();
    showView("open");
    requestAnimationFrame(naarVeld);
  });
  // Mijn werk heeft geen zoekveld; / brengt je naar het bestaande filter (Alles, Items, To-do's).
  useCommando("lijst.zoeken", () => {
    const knop = lijstRef.current?.querySelector<HTMLElement>(".mw-kinds button[aria-pressed='true']");
    if (!knop) return false;
    knop.focus();
  });
  // De skip-link "Naar de inhoud" brengt je hier meteen op de eerste taak (M2: Tab, Enter).
  const naarLijst = lijst.naarLijst;
  useEffect(() => {
    const opKlik = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.(".skip-link")) return;
      window.setTimeout(() => {
        const a = document.activeElement;
        if (!a || a === document.body || a.id === "inhoud") naarLijst();
      }, 0);
    };
    document.addEventListener("click", opKlik);
    return () => document.removeEventListener("click", opKlik);
  }, [naarLijst]);
  const mac = opMac();

  const now = new Date(`${today}T12:00:00`);
  // Een lege start (NC-10, MW-14): geen strook met nullen, geen tabrij zonder keuze en geen terugblik zonder werk.
  const hasWork = tasks.length > 0;
  const canLookBack = hasWork && !departure;
  return (
    <article className="page page-plain page-wide my-work">
      {/* Compacte kop (MW-5, besluit 38): begroeting en datum op één regel, de strook eronder, het landschap als lage band. */}
      <header className="page-head mw-headline">
        <div className="mw-greet">
          <div className="mw-greet-line">
            <h1>{firstName ? `${greeting(hour)}, ${firstName}` : tx("mijnWerk.titel")}</h1>
            <p className="mw-date">
              {firstName && <span>{tx("mijnWerk.titel")}</span>}
              <time dateTime={today}>{dayHeading.format(now)}</time>
            </p>
          </div>
          {(hasWork || canLookBack) && (
          <div className="mw-greet-line">
          {hasWork && (
          <div className="mw-strip" role="group" aria-label={tx("mijnWerk.dag")}>
            <span className={"mw-stat" + (counts.overdue ? " late" : "")}><AlertCircle aria-hidden /> <strong>{counts.overdue}</strong> {tx("mijnWerk.teLaat")}</span>
            <span className="mw-stat"><Sun aria-hidden /> <strong>{counts.today}</strong> {tx("mijnWerk.vandaag")}</span>
            <span className="mw-stat"><CalendarClock aria-hidden /> <strong>{counts.nextDays}</strong> {tx("mijnWerk.komendeDagen")}</span>
            <button type="button" className="mw-stat" onClick={() => [...document.querySelectorAll<HTMLElement>(".mobile-bar .bell, .brand-row .bell")].find((bell) => bell.getClientRects().length)?.click()}>
              <Bell aria-hidden /> <strong>{unreadNow}</strong> {unreadNow === 1 ? tx("mijnWerk.melding") : tx("mijnWerk.meldingen")}
            </button>
          </div>
          )}
          {/* De stapel bestaat uit te laat werk en, met Inbox naar nul, wat er nieuw is in de Inbox. */}
          <AfhandelenKnop n={counts.overdue + (inboxNul ? unreadNow : 0)} />
          {canLookBack && !returnOpen && (
            <button type="button" className="mw-stat mw-lookback" aria-expanded={false} onClick={() => setReturnOpen(true)}>
              <CalendarClock aria-hidden /> {tx("terug.titel")}
            </button>
          )}
          </div>
          )}
        </div>
        <DayLandscape hour={hour} />
      </header>

      <div className="mw-layout">
      <div className="mw-main-col" ref={lijstRef}>
      {(departure || returnOpen) && (
        <ReturnSummary key={departure ?? "manual"} departure={departure} today={today} tasks={tasks} planned={planIds} onPlan={planIt} open={returnOpen} onOpenChange={setReturnOpen} />
      )}
      {showCard && (
        <DayStartCard
          proposal={proposal!}
          tasks={byId}
          today={today}
          small={start === "klein"}
          enter={startEnter}
          onTake={(ids) => {
            keepStart("weg");
            const before = planIds;
            const after = [...before, ...ids.filter((id) => !before.includes(id))];
            savePlan(after);
            // Ongedaan maken zet ook de kaart terug.
            const s = planStep(tx("ongedaan.dagstart"), before, after, null);
            offerUndo(tx("dagstart.staatKlaar"), { ...s, run: async () => { const x = await s.run(); if (x.restored) keepStart("open"); return x; } });
          }}
          onWalk={() => { setWalkSoort("laat"); setWalk(proposal!.late); }}
          onAway={() => keepStart("weg")}
          onSmall={(small) => keepStart(small ? "klein" : "open")}
        />
      )}
      {walk && view === "open" && (
        <WalkThrough
          queue={walk}
          tasks={byId}
          today={today}
          planned={new Set(planIds)}
          postponed={new Set(dayStart?.postponed ?? [])}
          finishPanel={finishPanel}
          onFinish={(t) => void tryComplete(t)}
          onPlan={(t) => planIt(t)}
          onLater={(t) => void naarLater(t, addDays(today, 1), true)}
          onDeadline={(t, day) => void reschedule(t, day)}
          onPark={(t, day) => void park(t, day)}
          onRemove={(t) => void weg(t)}
          titel={walkSoort}
          onClose={() => { setConfirming(null); setWalk(null); }}
        />
      )}
      {/* Eén tabrij (besluit 38): links te doen of afgerond, rechts welke soort. Niets om te kiezen: geen rij met nullen (NC-10). */}
      {(hasWork || finished.length > 0 || view !== "open") && (
      <div className="mw-tabs">
      <div className="mw-filters mw-views" role="group" aria-label={tx("mijnWerk.weergave")}>
        {([["open", tx("mijnWerk.teDoen"), null, 0], ["today", tx("mijnWerk.vandaagKlaar"), tx("mijnWerk.kop.vandaagKort"), doneToday.length], ["recent", tx("mijnWerk.kop.recent"), tx("mijnWerk.kop.recentKort"), finished.length]] as const).map(([k, label, short, n]) => (
          <button key={k} type="button" aria-pressed={view === k} title={k === "recent" ? tx("mijnWerk.recentKlaar") : undefined} onClick={() => showView(k)}>
            {k !== "open" && <CircleCheck aria-hidden />}{" "}
            {short ? <><span className="mw-tab-long">{label}</span><span className="mw-tab-short" aria-hidden>{short}</span></> : label}
            {k !== "open" && <> <span>{n}</span></>}
          </button>
        ))}
      </div>
      {(view === "open" ? hasWork : finishedList.length > 0) && (
        <div className="mw-filters mw-kinds" role="group" aria-label={tx("mijnWerk.toon")}>
          {([["all", tx("mijnWerk.alles"), filterCounts.all], ["item", tx("mijnWerk.items"), filterCounts.item], ["todo", tx("mijnWerk.todos"), filterCounts.todo]] as const).map(([k, label, n]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label} <span>{n}</span>
            </button>
          ))}
          {lists.length > 0 && <ListFilterMenu lists={lists} counts={listCounts} current={list} onPick={pickList} onSave={(i) => void saveList(i)} onDelete={(l) => void deleteList(l)} />}
        </div>
      )}
      </div>
      )}
      {view === "open" && (
      <div className="mw-bar">
        {eenRegel
          ? <QuickEenRegel add={(value, input) => void addTodo(value, input)} addItem={(r, b, input) => void addItem(r, b, input)} addMany={(regels) => void addMany(regels)} today={today} />
          : <QuickTodo add={(value, input) => void addTodo(value, input)} today={today} />}
      </div>
      )}

      {view !== "open" && <FinishedWork tasks={finishedShown} today={today} byDay={view === "recent"} error={finishedError} onRetry={reloadFinished} onReopen={(t) => void heropen(t)} empty={view === "today" ? tx("mijnWerk.leegVandaagKlaar") : tx("mijnWerk.leegRecentKlaar")} />}

      {/* Een nieuw account ziet hier de rondleiding (batch 6); ieder ander de gewone lege staat. */}
      {view === "open" && (
      <Rondleiding data={rondleiding} keuze={teamKeuze} eigenTodo={Boolean(rondleiding) && [...tasks, ...finished].some((x) => x.kind === "todo" && !rondleiding!.gemaakt.includes(x.id))}>
      {sections.length === 0 && (
        <div className="empty-state">
          <ListChecks aria-hidden />
          {list ? tx("takenlijst.leeg", { naam: list.name }) : filter === "item" ? tx("mijnWerk.leegFilterItems") : filter === "todo" ? tx("mijnWerk.leegFilterTodos") : tx("mijnWerk.leeg")}
          {filter !== "todo" && (
            <Link href={teamHref} className="btn small">{tx("mijnWerk.leegKnop")}</Link>
          )}
        </div>
      )}
      </Rondleiding>
      )}

      {view === "open" && sections.map((s) => {
        const isOpen = vakOpen(s, open);
        const inVak = sectionTasks(s);
        const laat = s.key === "overdue" ? lateTasks(s, today) : [];
        const nieuw = s.collapsed ? inVak.filter((t) => isNew(t, today) && !zelfGemaakt.current.has(t.id)) : [];
        // De twee periodes schuiven elke dag mee en lopen daardoor vaak over een zondag heen.
        const label = s.range ? workRangeLabel(s.range) : s.key === "plan" ? tx("mijnDag.titel") : s.label;
        const isPlan = s.key === "plan";
        const plek = filter === "item" ? null : sectionPlace(s, today);
        // Naar Mijn dag slepen (achteraan), of eruit door het in een ander vak los te laten.
        const dropProps = {
          onDragOver: (e: React.DragEvent) => {
            if (!e.dataTransfer.types.includes(PLAN_DRAG)) return;
            e.preventDefault();
            if (isPlan) setDropBefore(null);
          },
          onDragLeave: (e: React.DragEvent) => {
            if (isPlan && !e.currentTarget.contains(e.relatedTarget as Node)) setDropBefore(undefined);
          },
          onDrop: (e: React.DragEvent) => {
            if (isPlan) return dropOnPlan(e, null);
            const dragged = e.dataTransfer.getData(PLAN_DRAG);
            e.preventDefault();
            setDragging(null);
            setDropBefore(undefined);
            const t = tasks.find((x) => x.id === dragged);
            if (t && planIds.includes(dragged)) unplan(t);
          },
        };
        return (
          <section key={s.key} className={`mw-section mw-${s.key}` + (isPlan && dragging && dropBefore !== undefined ? " is-drop" : "")} {...dropProps}>
            <h2>
              {s.key === "overdue" ? (
                // Te laat klapt nooit dicht (MW-11): geen knop, wel dezelfde kop.
                <span className="mw-kop">{label} <span className="muted">{s.count}</span></span>
              ) : (
                <button type="button" aria-expanded={isOpen} onClick={() => toggleSection(s.key, isOpen)}>
                  {isOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />} {isPlan && <Sun aria-hidden className="mw-plan-icon" />} {label} <span className="muted">{s.count}{nieuw.length > 0 && <> · <span className="mw-tab-long">{tx("mijnWerk.nieuwSindsGisteren", { n: nieuw.length })}</span><span className="mw-tab-short" aria-hidden>{tx("mijnWerk.nieuwKort", { n: nieuw.length })}</span></>}</span>
                </button>
              )}
              {s.key === "overdue" && <LateMenu tasks={laat} today={today} onMove={(l) => void moveLate(l)} onRemind={(l) => void remindLate(l)} />}
              {s.key === "overdue" && lab && !walk && laat.length > 1 && (
                <button type="button" className="mw-late-btn" onClick={() => { setWalkSoort("laat"); setWalk(laat.map((t) => t.id)); }}>{tx("dagstart.doorlopenKort")}</button>
              )}
              {/* Ook als het vak dicht is: juist daar verdwijnt anders iets ongezien. */}
              {s.key === "none" && lab && !walk && s.items.length > 0 && (
                <button type="button" className="mw-late-btn" onClick={() => { setWalkSoort("geen"); setWalk(s.items.map((t) => t.id)); }}>{tx("dagstart.doorlopenKort")}</button>
              )}
            </h2>
            {s.key === "none" && <NieuwZonderDatum tasks={nieuw.filter((t) => t.kind === "todo" && t.canEdit && !t.day)} today={today} onPlan={planSamen} onPark={lab ? parkeerSamen : undefined} onRemove={wegSamen} />}
            {isPlan && isOpen && s.count > 0 && <p className="muted mw-plan-hint">{tx("mijnDag.uitleg")}</p>}
            {isOpen && isPlan && !showCard && carry.length > 0 && (
              <p className="mw-carry">
                <SunDim aria-hidden /> {carry.length === 1 ? tx("mijnDag.eerderEen") : tx("mijnDag.eerder", { n: carry.length })}
                <button type="button" className="btn small" onClick={() => changePlan([...planIds, ...carry.filter((id) => !planIds.includes(id))], { label: tx("ongedaan.mijnDagOvergenomen"), id: null, toast: carry.length === 1 ? tx("ongedaan.overgenomenEen") : tx("ongedaan.overgenomen", { n: carry.length }) })}>{tx("mijnDag.overnemen")}</button>
                <button type="button" className="btn ghost small" onClick={() => savePlan(planIds)}>{tx("mijnDag.nietOvernemen")}</button>
              </p>
            )}
            {isOpen && (
              <ul className="mw-list">
                {isPlan && s.count === 0 && <li className={"mw-plan-empty" + (dragging ? " is-drop" : "")}><span className="alleen-muis">{tx("mijnDag.leeg")}</span><span className="alleen-touch">{tx("mijnDag.leegMobiel")}</span></li>}
                {s.items.map((t) => row(t, false, s.under[t.id] ?? [], s.subtasks[t.id], isPlan, !isPlan && !firstRows.has(t.id)))}
                {isPlan && s.count > 0 && dragging && <li className={"mw-plan-end" + (dropBefore === null ? " mw-drop-before" : "")} aria-hidden />}
                {s.heads.map((h) => (
                  <li key={h.id} className="rij mw-row mw-head">
                    <span className="mw-head-icon rij-vink" aria-hidden><Link2 /></span>
                    <div className="mw-main rij-hoofd">
                      <ItemLink id={h.id} className="mw-title">{h.title}</ItemLink>
                      <div className="mw-meta">
                        <span className="muted">{tx("mijnWerk.itemKopje")}</span>
                        {foldButton(h.id, s.under[h.id]?.length ?? 0)}
                      </div>
                    </div>
                    <div className="rij-acties">{addButton(h.id, h.title)}</div>
                    {nested(h.id, h.title, s.under[h.id] ?? [])}
                  </li>
                ))}
              </ul>
            )}
            {isOpen && plek && <VakToevoegen add={(regel, terug) => void addTodo(regel, terug)} plek={plek} vak={label} />}
          </section>
        );
      })}
      {view === "open" && parked.length > 0 && (
        <section className="mw-section mw-parked">
          <h2>
            <button type="button" aria-expanded={parkedOpen} onClick={() => setParkedOpen(!parkedOpen)}>
              {parkedOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />} {tx("dagstart.geparkeerdKop")} <span className="muted">{parked.length}</span>
            </button>
          </h2>
          {parkedOpen && <ul className="mw-list">{[...parked].sort((a, b) => a.reminder!.localeCompare(b.reminder!)).map((t) => row(t))}</ul>}
        </section>
      )}
      </div>
      {side}
      </div>
    </article>
  );
}

/** Het menu achter de puntjes in een rij: naam aanpassen, en to-do's bij een item (1.50). */
interface PlanMenu {
  planned: boolean;
  first: boolean;
  last: boolean;
  onPlan: () => void;
  onUnplan: () => void;
  onNudge: (dir: -1 | 1) => void;
}

function WaitingItems({ task }: { task: Task }) {
  const waiting = task.waitingItems ?? [];
  const ready = waiting.filter(i => !i.otherBlockers);
  const later = waiting.filter(i => i.otherBlockers);
  const label = ready.length ? tx(ready.length === 1 ? "verder.een" : "verder.meer", { n: ready.length })
    : tx(later.length === 1 ? "verder.andereEen" : "verder.andere", { n: later.length });
  return (
    <Popover label={tx("verder.titel") + " · " + label} triggerClassName="mw-impact" width={320}
      trigger={<><ArrowRight aria-hidden size={14} /> {label}</>}>
      {close => <div className="menu">
        {([ready, later] as const).map((items, i) => items.length ? (
          <div key={i}>
            <p className="muted pop-note">{tx(i === 0 ? "verder.direct" : "verder.ook")}</p>
            {items.map(item => (
              <ItemLink className="menu-item mw-impact-link" key={item.rowId} id={item.rowId} onClick={close}>
                <span>{item.title || tx("terug.naamloos")}</span>
                {item.owners.length > 0 && <small className="muted">{item.owners.join(", ")}</small>}
              </ItemLink>
            ))}
          </div>
        ) : null)}
      </div>}
    </Popover>
  );
}

/** Wat je zelf open of dicht klapte; Te laat staat altijd open. */
const vakOpen = (s: Pick<MyWorkSection, "key" | "collapsed">, open: MyWorkOpen) => s.key === "overdue" || (open[s.key] ?? !s.collapsed);

type MenuPart = "park" | "item" | "priority" | "list" | "repeat" | "reminder";
const PART_TITLES = { park: "dagstart.parkeren", item: "bijItem.zetten", priority: "mijnWerk.prioriteit", list: "takenlijst.titel", repeat: "mijnWerk.herhalen", reminder: "notities.herinnering" } as const;

function RowMenu({ task, plan, onLater, begin, onDicht, onFinish, onRename, onAddTodo, onLink, today, lists, onPriority, onRepeat, onReminder, onList, onNewList, onPark }: { task: Task; plan: PlanMenu;
  /** Morgen of Volgende week uit de snelle rij. */
  onLater: (day: string) => void;
  /** Meteen op een onderdeel openen (L op een to-do zonder datum: Parkeren). */
  begin: MenuPart | null;
  onDicht: () => void;
  onFinish: () => void; onRename: () => void; onAddTodo: () => void; onLink: (item: { id: string; title: string } | null) => void;
  today: string;
  lists: TaskList[];
  onPriority: (p: Priority) => void;
  onRepeat: (rule: string | null) => void;
  onReminder: (at: string | null) => void;
  onList: (l: TaskList) => void;
  onNewList: (name: string) => void;
  /** Dagstart (Labs): parkeren tot een dag. */
  onPark?: (day: string) => void;
}) {
  const [part, setPart] = useState<MenuPart | null>(null);
  useEffect(() => {
    if (begin) setPart(begin);
  }, [begin]);
  const picking = part === "item";
  const setPicking = (on: boolean) => setPart(on ? "item" : null);
  const own = task.kind === "todo" && task.canEdit;
  return (
    <Popover
      label={tx("mijnWerk.menu", { titel: task.title || "Naamloos" })}
      triggerClassName="icon-btn mw-menu"
      trigger={<MoreHorizontal aria-hidden />}
      width={picking ? 320 : part === "repeat" || part === "reminder" || part === "park" ? 290 : 250}
      onClose={() => { setPicking(false); onDicht(); }}
    >
      {(close) =>
        picking ? (
          <ItemPicker
            current={task.forItemId}
            onPick={(item) => {
              close();
              onLink(item);
            }}
            onUnlink={() => {
              close();
              onLink(null);
            }}
          />
        ) : part ? (
          <div className="mw-menu-part">
            <button type="button" className="menu-back" onClick={() => setPart(null)}><ChevronLeft aria-hidden /> {tx(PART_TITLES[part])}</button>
            {part === "park" && onPark && <ParkMenu today={today} onPick={(day) => (close(), onPark(day))} />}
            {part === "priority" && <PriorityMenu value={task.priority ?? 0} onChange={(p) => (close(), onPriority(p))} />}
            {part === "list" && <ListChoice lists={lists} current={task.listId} onPick={(l) => (close(), onList(l))} onCreate={(name) => (close(), onNewList(name))} />}
            {part === "repeat" && <RepeatMenu value={parseRepeat(task.repeat)} due={task.day} today={today} onChange={(r) => (close(), onRepeat(r && formatRepeat(r)))} />}
            {part === "reminder" && <ReminderMenu value={task.reminder ?? null} due={task.day} today={today} onChange={(at) => (close(), onReminder(at))} />}
          </div>
        ) : (
          <div className="menu mw-row-menu">
            <SnelRij
              mijnDag={{ aan: plan.planned, run: () => (close(), plan.planned ? plan.onUnplan() : plan.onPlan()) }}
              morgen={() => (close(), onLater(addDays(today, 1)))}
              volgendeWeek={() => (close(), onLater(postponeChoices(today)[2]!.day))}
              uitleg={task.kind === "item" ? tx("snelrij.herinnering") : undefined}
              laterUit={task.kind === "todo" && !task.canEdit}
            />
            {plan.planned && (
              <>
                {!plan.first && (
                  <button type="button" className="menu-item" onClick={() => (close(), plan.onNudge(-1))}>
                    <ArrowUp aria-hidden /> {tx("mijnDag.omhoog")}
                  </button>
                )}
                {!plan.last && (
                  <button type="button" className="menu-item" onClick={() => (close(), plan.onNudge(1))}>
                    <ArrowDown aria-hidden /> {tx("mijnDag.omlaag")}
                  </button>
                )}
              </>
            )}
            {task.canEdit && (
              <button type="button" className="menu-item" onClick={() => (close(), onRename())}>
                <Pencil aria-hidden /> {tx("mijnWerk.naamAanpassen")}
              </button>
            )}
            {own && (
              <button type="button" className="menu-item" onClick={() => setPart("priority")}>
                <Flag aria-hidden className={task.priority ? `tt-flag p-${task.priority}` : undefined} /> {tx("mijnWerk.prioriteit")} {!!task.priority && <span className="muted">{PRIORITY_NAMES[task.priority]}</span>}
              </button>
            )}
            {own && task.source === "notes" && lists.length > 0 && (
              <button type="button" className="menu-item" onClick={() => setPart("list")}>
                <List aria-hidden /> {tx("takenlijst.titel")} {task.listName && <span className="muted">{task.listName}</span>}
              </button>
            )}
            {own && (
              <button type="button" className="menu-item" onClick={() => setPart("repeat")}>
                <RepeatIcon aria-hidden /> {tx("mijnWerk.herhalen")} {task.repeat && <span className="muted">{repeatLabel(parseRepeat(task.repeat)!, task.day)}</span>}
              </button>
            )}
            <button type="button" className="menu-item" onClick={() => setPart("reminder")}>
              <Bell aria-hidden /> {tx("notities.herinnering")} {task.reminder && <span className="muted">{reminderLabel(task.reminder, today)}</span>}
            </button>
            {own && onPark && (
              <button type="button" className="menu-item" onClick={() => setPart("park")}>
                <MoonStar aria-hidden /> {tx("dagstart.parkeren")}
              </button>
            )}
            {task.kind === "item" && task.canEdit && (
              <button type="button" className="menu-item" onClick={() => (close(), onFinish())}>
                <CircleCheck aria-hidden /> {tx("afvinken.menu")}
              </button>
            )}
            {task.kind === "item" && (
              <button type="button" className="menu-item" onClick={() => (close(), onAddTodo())}>
                <Plus aria-hidden /> {tx("mijnWerk.todoErbij")}
              </button>
            )}
            {task.kind === "todo" && task.canEdit && (
              <button type="button" className="menu-item" onClick={() => setPicking(true)}>
                <Link2 aria-hidden /> {task.forItemId ? tx("bijItem.ander") : tx("bijItem.zetten")}
              </button>
            )}
            {task.kind === "todo" && task.canEdit && task.forItemId && (
              <button type="button" className="menu-item" onClick={() => (close(), onLink(null))}>
                <Unlink aria-hidden /> {tx("bijItem.los")}
              </button>
            )}
          </div>
        )
      }
    </Popover>
  );
}

/**
 * Afgerond werk (#55): items die op een klaar-status gingen (zoals Live of Afgerond) en afgevinkte to-do's, nieuwste
 * eerst. Bij de afgelopen 14 dagen per dag onder een kopje. Het vinkje zet iets weer open.
 */
function FinishedWork({ tasks, today, byDay, error, empty, onRetry, onReopen }: { tasks: Task[]; today: string; byDay: boolean; error: boolean; empty: string; onRetry: () => void; onReopen: (t: Task) => void }) {
  // Foutstaat (F2): zeggen wat er mis is en opnieuw kunnen proberen.
  if (error && !tasks.length) return (
    <div className="empty-state" role="alert">
      <AlertCircle aria-hidden />
      {tx("mijnWerk.klaarNietGeladen")}
      <button type="button" className="btn small" onClick={onRetry}><RotateCcw aria-hidden /> {tx("staat.opnieuw")}</button>
    </div>
  );
  if (!tasks.length) return <div className="empty-state"><CircleCheck aria-hidden />{empty}</div>;
  const days: { day: string; items: Task[] }[] = [];
  for (const t of tasks) {
    const day = byDay ? (t.finishedDay ?? today) : today;
    const last = days[days.length - 1];
    if (last?.day === day) last.items.push(t);
    else days.push({ day, items: [t] });
  }
  const yesterday = addDays(today, -1);
  const heading = (day: string) => (day === today ? tx("datum.vandaag") : day === yesterday ? tx("datum.gisteren") : capital(dayHeading.format(new Date(`${day}T12:00:00`))));
  return (
    <>
      <p className="muted mw-plan-hint">{tx("mijnWerk.klaarUitleg")}</p>
      {days.map(({ day, items }) => (
        <section key={day} className="mw-section mw-finished">
          {byDay && (
            <h2>
              <span className="mw-finished-day">{heading(day)} <span className="muted">{items.length}</span></span>
            </h2>
          )}
          <ul className="mw-list">
            {items.map((t) => {
              const time = t.finishedAt ? clock.format(new Date(t.finishedAt)) : null;
              return (
                <li key={t.id} className={`rij mw-row kind-${t.kind} is-finished`}>
                  <button type="button" className={"tt-check is-done rij-vink" + (t.kind === "item" ? " square" : "")} disabled={!t.canEdit} title={t.canEdit ? tx("mijnWerk.weerOpen") : tx("lijstToetsen.magNiet")} aria-label={tx("mijnWerk.weerOpenVan", { titel: t.title || "Naamloos" })} onClick={() => onReopen(t)}>
                    <Check aria-hidden />
                  </button>
                  <div className="mw-main rij-hoofd">
                    <ItemLink id={t.id} className="mw-title">{t.title || "Naamloos"}</ItemLink>
                    <div className="mw-meta">
                      {t.parentTitle && <span className="mw-parent"><CornerDownRight aria-hidden /> {t.parentTitle}</span>}
                      {t.kind === "todo" && t.forItemId && (
                        <ItemLink id={t.forItemId} className="mw-parent mw-for-item"><CornerDownRight aria-hidden /> {t.forItemTitle}</ItemLink>
                      )}
                      {t.kind === "item" && <span className="muted">{t.databaseTitle}{t.groupName ? ` · ${t.groupName}` : ""}</span>}
                      {t.kind === "todo" && t.listName && <span className={`chip c-${t.listColor ?? "gray"}`}>{t.listName}</span>}
                    </div>
                  </div>
                  {t.kind === "item" && t.statusName && <span className={`chip rij-status c-${t.statusColor ?? "gray"}`}>{t.statusName}</span>}
                  {time && <span className="rij-datum mw-day" title={tx("mijnWerk.klaarOm", { tijd: time })}>{time}</span>}
                  <span className="rij-acties" />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
