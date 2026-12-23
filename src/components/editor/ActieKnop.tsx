"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, Kanban, ListTodo } from "lucide-react";
import { useBlockNoteEditor, useComponentsContext, usePortalElement } from "@blocknote/react";
import { actieDoelAction, findBoardTargets } from "@/app/actions";
import { opMac } from "@/components/Toetsen";
import { Popover } from "@/components/database/Popover";
import { kanTodoWorden, type EditorDeel, type EditorRegel } from "@/lib/actieregel";
import type { ActieDoel } from "@/lib/action-items";
import { toonToets } from "@/lib/commandos";
import { bordblokken } from "@/lib/page-filter";
import { t } from "@/lib/teksten";
import { leesLaatsteBord } from "./laatste-bord";

type Bord = { id: string; title: string };
/** Een regel omzetten; zonder `bord` bepaalt de regel zelf waar hij landt (een genoemd bord, of jij). */
export type MaakActie = (blockId: string | null, bord?: string) => void;
/** Wat je bij een regel koos (het chipje): Ctrl+Enter op die regel volgt het. `bord` null is "voor jou". */
export type GekozenPlek = { blockId: string; bord: string } | null;

/** De toets om van een regel een to-do te maken, zoals hij op dit apparaat heet. */
export const actieToets = () => toonToets("mod+enter", opMac()).join(opMac() ? "" : "+");

/** De borden waar je op mag schrijven; één keer per keer dat het menu opengaat. */
function useBorden(open: boolean) {
  const [borden, setBorden] = useState<Bord[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    findBoardTargets("").then((b) => live && setBorden(b.filter((x) => x.isBoard)), () => live && setBorden([]));
    return () => {
      live = false;
    };
  }, [open]);
  return borden;
}

/** Waar de to-do komt: bij jou, of als item op een bord. */
function PlekKeuze({ kies }: { kies: (bord?: string) => void }) {
  const borden = useBorden(true);
  return (
    <div className="menu">
      <button type="button" className="menu-item" onClick={() => kies()}>
        <ListTodo aria-hidden /> <span className="menu-label">{t("actie2.zelf")}</span>
      </button>
      <p className="menu-heading">{t("actie2.bord")}</p>
      {borden?.map((b) => (
        <button key={b.id} type="button" className="menu-item" onClick={() => kies(b.id)}>
          <Kanban aria-hidden /> <span className="menu-label">{b.title}</span>
        </button>
      ))}
      {borden === null && <p className="muted pop-note">{t("staat.laden")}</p>}
      <p className="muted pop-note">{t(borden?.length ? "actie2.anderBord" : borden ? "actie2.geenBord" : "actie2.anderBord")}</p>
    </div>
  );
}

/** Knop in de opmaakbalk (elke regel): Maak er een to-do van, met daarna de keuze waar hij komt. */
export function ActieInOpmaakbalk({ maak }: { maak: MaakActie }) {
  const C = useComponentsContext();
  const [open, setOpen] = useState(false);
  const borden = useBorden(open);
  const portal = usePortalElement();
  if (!C) return null;
  return (
    <C.Generic.Menu.Root portalElement={portal} onOpenChange={setOpen}>
      <C.Generic.Menu.Trigger>
        <C.FormattingToolbar.Button className="bn-button" label={t("actie2.maak")} mainTooltip={t("actie2.maak")} secondaryTooltip={actieToets()} icon={<ListTodo size={16} />} />
      </C.Generic.Menu.Trigger>
      <C.Generic.Menu.Dropdown className="bn-menu-dropdown">
        <C.Generic.Menu.Label>{t("actie2.kiesPlek")}</C.Generic.Menu.Label>
        <C.Generic.Menu.Item icon={<ListTodo size={16} />} onClick={() => maak(null)}>{t("actie2.zelf")}</C.Generic.Menu.Item>
        {borden?.map((b) => (
          <C.Generic.Menu.Item key={b.id} icon={<Kanban size={16} />} onClick={() => maak(null, b.id)}>{b.title}</C.Generic.Menu.Item>
        ))}
      </C.Generic.Menu.Dropdown>
    </C.Generic.Menu.Root>
  );
}

interface Plek {
  blockId: string;
  left: number;
  top: number;
  /** Pagina's die in de regel genoemd zijn (misschien een bord). */
  pages: string[];
}

/** Zo lang na het loslaten van Ctrl blijft het chipje staan, en wisselt Tab de plek. */
const TAB_NA_CTRL = 2500;

const plekNaam = (d: ActieDoel) => (d.groep ? `${d.title} › ${d.groep}` : d.title);

/**
 * Bij de regel waar je staat: waar de to-do landt, vóórdat je hem maakt. Bij een regel met een vinkje altijd, en bij elke
 * andere regel zodra je Ctrl (of Cmd) even vasthoudt. Klikken maakt hem. Het knopje ernaast wisselt in één klik tussen
 * "voor jou" en het bord dat we voorstellen (besluit 43); het pijltje kiest een ander bord.
 *
 * Tab wisselt ook, maar alleen vlak na het vasthouden van Ctrl. Bij elke andere Tab blijft inspringen inspringen: het
 * chipje staat bij een vinkjesregel er immers altijd.
 */
export function ActieBijRegel({ pageId, wrap, maak, gekozen }: { pageId: string; wrap: RefObject<HTMLDivElement | null>; maak: MaakActie; gekozen: RefObject<GekozenPlek> }) {
  const editor = useBlockNoteEditor();
  const [plek, setPlek] = useState<Plek | null>(null);
  const [genoemd, setGenoemd] = useState<Record<string, ActieDoel | null>>({});
  const [voorstel, setVoorstel] = useState<ActieDoel | null>(null);
  /** De regel waarvan je de to-do liever op het voorgestelde bord zet. */
  const [opBord, setOpBord] = useState<string | null>(null);
  const [tabKan, setTabKan] = useState(false);
  const ctrl = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  /** Wat Tab nu doet, of null als er niets te wisselen valt. */
  const wissel = useRef<(() => void) | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let frame = 0;
    let wacht: ReturnType<typeof setTimeout> | undefined;
    const meet = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const actief = document.activeElement;
        if (actief?.closest(".popover") && box.current) return;
        const block = el.contains(actief) ? (editor.getTextCursorPosition().block as unknown as EditorRegel) : null;
        const past = block && kanTodoWorden(block) && (ctrl.current || (block.type === "checkListItem" && block.props.checked !== true));
        const regel = past ? el.querySelector<HTMLElement>(`[data-node-type="blockContainer"][data-id="${block.id}"] .bn-inline-content`) : null;
        if (!block || !regel) return setPlek(null);
        const range = document.createRange();
        range.selectNodeContents(regel);
        const eind = [...range.getClientRects()].at(-1) ?? regel.getBoundingClientRect();
        const kader = el.getBoundingClientRect();
        const breed = box.current?.offsetWidth ?? 200;
        const naast = eind.right - kader.left + 14;
        const ruimte = naast + breed <= kader.width;
        setPlek({
          blockId: block.id,
          left: Math.round(ruimte ? naast : Math.max(0, kader.width - breed)),
          top: Math.round((ruimte ? eind.top + eind.height / 2 - 13 : eind.bottom + 2) - kader.top),
          pages: (block.content as EditorDeel[]).flatMap((c) => (c.type === "mention" && c.props?.kind === "page" && c.props.targetId ? [c.props.targetId] : [])),
        });
      });
    };
    const zet = (aan: boolean) => {
      if (ctrl.current === aan) return;
      ctrl.current = aan;
      setTabKan(aan);
      meet();
    };
    const straksWeg = () => {
      clearTimeout(wacht);
      wacht = setTimeout(() => zet(false), TAB_NA_CTRL);
    };
    const onKey = (e: KeyboardEvent) => {
      const mod = e.key === "Control" || e.key === "Meta";
      if (e.type === "keyup") {
        if (e.key === "Tab" && ctrl.current) return;
        if (mod && ctrl.current) return straksWeg();
        clearTimeout(wacht);
        return zet(false);
      }
      clearTimeout(wacht);
      if (!mod) return zet(false);
      // Even wachten, zodat Ctrl+C en Ctrl+B niets laten flitsen.
      wacht = setTimeout(() => zet(true), e.repeat ? 0 : 350);
    };
    const tab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !ctrl.current || !wissel.current || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !(e.target as Element).closest?.(".bn-editor")) return;
      e.preventDefault();
      e.stopPropagation();
      wissel.current();
      straksWeg();
    };
    const uit = () => setTimeout(meet, 0);
    const stopKeuze = editor.onSelectionChange(meet);
    const stopTekst = editor.onChange(meet);
    el.addEventListener("focusin", meet);
    el.addEventListener("focusout", uit);
    el.addEventListener("keydown", tab, true);
    el.addEventListener("keydown", onKey);
    el.addEventListener("keyup", onKey);
    window.addEventListener("resize", meet);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(wacht);
      stopKeuze?.();
      stopTekst?.();
      el.removeEventListener("focusin", meet);
      el.removeEventListener("focusout", uit);
      el.removeEventListener("keydown", tab, true);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("keyup", onKey);
      window.removeEventListener("resize", meet);
    };
  }, [editor, wrap]);

  // Een genoemd bord (# in de regel): alleen als je er ook echt iets op mag zetten.
  const inRegel = plek?.pages;
  useEffect(() => {
    for (const id of inRegel ?? []) {
      if (id in genoemd) continue;
      setGenoemd((g) => ({ ...g, [id]: null }));
      void actieDoelAction(pageId, { genoemd: [id] }).then((d) => setGenoemd((g) => ({ ...g, [id]: d })), () => undefined);
    }
  }, [inRegel, genoemd, pageId]);

  // Het voorstel hangt van de pagina af: opnieuw vragen als het chipje bij een andere regel komt, want er kan een bord
  // bijgekomen zijn. Tot het antwoord er is, blijft het vorige staan.
  const blockId = plek?.blockId;
  const gevraagd = useRef("");
  useEffect(() => {
    if (!blockId) return;
    const opPagina = bordblokken(editor.document as unknown[]);
    const laatste = leesLaatsteBord();
    const vraag = [pageId, laatste, ...opPagina].join();
    if (gevraagd.current === vraag) return;
    gevraagd.current = vraag;
    void actieDoelAction(pageId, { opPagina, laatste }).then((d) => gevraagd.current === vraag && setVoorstel(d), () => {
      if (gevraagd.current === vraag) gevraagd.current = "";
    });
  }, [blockId, editor, pageId]);

  const bord = plek?.pages.map((id) => genoemd[id]).find(Boolean) ?? null;
  // Noemt de regel zelf een bord, dan ligt de plek al vast.
  const kan = plek && !bord ? voorstel : null;
  const doel = bord ?? (kan && opBord === blockId ? kan : null);
  wissel.current = kan && blockId ? () => setOpBord((b) => (b === blockId ? null : blockId)) : null;
  const gekozenBord = !bord && doel ? doel.id : null;
  // Je keuze blijft bij de regel staan, ook als het chipje intussen weg is.
  const vast = opBord && voorstel && !(bord && opBord === blockId) ? voorstel.id : null;
  useEffect(() => {
    gekozen.current = opBord && vast ? { blockId: opBord, bord: vast } : null;
  }, [gekozen, opBord, vast]);

  if (!plek) return null;
  const label = doel ? t("actie2.op", { bord: plekNaam(doel) }) : t("actie2.voorJou");
  const andere = kan && (doel ? t("actie2.lieverJou") : t("actie2.liever", { bord: plekNaam(kan) }));
  return (
    <div ref={box} className="actie-regel" style={{ left: plek.left, top: plek.top }} contentEditable={false} onMouseDown={(e) => e.preventDefault()}>
      <button type="button" className="actie-maak" title={`${t("actie2.maak")} (${actieToets()})`} aria-label={`${t("actie2.maak")}: ${label}`} onClick={() => maak(plek.blockId, gekozenBord ?? undefined)}>
        {doel ? <Kanban aria-hidden /> : <ListTodo aria-hidden />} <span className="actie-doel">{label}</span> <kbd aria-hidden>{toonToets("mod+enter", opMac())[0]} ↵</kbd>
      </button>
      {andere && (
        <button type="button" className="actie-plek" title={andere} aria-label={andere} onClick={() => wissel.current?.()}>
          {doel ? <ListTodo aria-hidden /> : <Kanban aria-hidden />} {tabKan && <kbd aria-hidden>Tab</kbd>}
        </button>
      )}
      <Popover label={t("actie2.kiesPlek")} trigger={<ChevronDown aria-hidden />} triggerClassName="actie-plek" width={250}>
        {(close) => <PlekKeuze kies={(id) => (close(), maak(plek.blockId, id))} />}
      </Popover>
    </div>
  );
}
