"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Kanban, ListTodo } from "lucide-react";
import { useBlockNoteEditor, useComponentsContext, usePortalElement } from "@blocknote/react";
import { findBoardTargets } from "@/app/actions";
import { Popover } from "@/components/database/Popover";
import { kanTodoWorden, type EditorDeel, type EditorRegel } from "@/lib/actieregel";
import { t } from "@/lib/teksten";

type Bord = { id: string; title: string };
/** Een regel omzetten; zonder `bord` bepaalt de regel zelf waar hij landt (een genoemd bord, of jij). */
export type MaakActie = (blockId: string | null, bord?: string) => void;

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
        <C.FormattingToolbar.Button className="bn-button" label={t("actie2.maak")} mainTooltip={t("actie2.maak")} secondaryTooltip="Ctrl+Enter" icon={<ListTodo size={16} />} />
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
  /** Pagina's die in de regel genoemd zijn (misschien een bord): id en naam. */
  pages: { id: string; label: string }[];
}

/**
 * Bij de regel waar je staat: waar de to-do landt, vóórdat je hem maakt. Bij een regel met een vinkje altijd, en bij elke
 * andere regel zodra je Ctrl (of Cmd) even vasthoudt. Klikken maakt hem; het pijltje kiest een bord.
 */
export function ActieBijRegel({ wrap, maak }: { wrap: React.RefObject<HTMLDivElement | null>; maak: MaakActie }) {
  const editor = useBlockNoteEditor();
  const [plek, setPlek] = useState<Plek | null>(null);
  const [borden, setBorden] = useState<Record<string, string | null>>({});
  const ctrl = useRef(false);
  const box = useRef<HTMLDivElement>(null);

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
        const breed = box.current?.offsetWidth ?? 170;
        const naast = eind.right - kader.left + 14;
        const ruimte = naast + breed <= kader.width;
        setPlek({
          blockId: block.id,
          left: Math.round(ruimte ? naast : Math.max(0, kader.width - breed)),
          top: Math.round((ruimte ? eind.top + eind.height / 2 - 13 : eind.bottom + 2) - kader.top),
          pages: (block.content as EditorDeel[]).flatMap((c) => (c.type === "mention" && c.props?.kind === "page" ? [{ id: c.props.targetId!, label: c.props.label ?? "" }] : [])),
        });
      });
    };
    const onKey = (e: KeyboardEvent) => {
      const los = e.type === "keyup" || !["Control", "Meta"].includes(e.key);
      clearTimeout(wacht);
      if (los) {
        if (ctrl.current) {
          ctrl.current = false;
          meet();
        }
        return;
      }
      // Even wachten, zodat Ctrl+C en Ctrl+B niets laten flitsen.
      if (!e.repeat) wacht = setTimeout(() => ((ctrl.current = true), meet()), 350);
      else if (!ctrl.current) wacht = setTimeout(() => ((ctrl.current = true), meet()), 0);
    };
    const uit = () => setTimeout(meet, 0);
    const stopKeuze = editor.onSelectionChange(meet);
    const stopTekst = editor.onChange(meet);
    el.addEventListener("focusin", meet);
    el.addEventListener("focusout", uit);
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
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("keyup", onKey);
      window.removeEventListener("resize", meet);
    };
  }, [editor, wrap]);

  // Een genoemd bord (# in de regel): alleen als je er ook echt iets op mag zetten.
  const genoemd = plek?.pages;
  useEffect(() => {
    for (const { id, label } of genoemd ?? []) {
      if (id in borden) continue;
      void findBoardTargets(label).then((r) => setBorden((b) => ({ ...b, [id]: r.find((x) => x.id === id)?.title ?? null })), () => undefined);
    }
  }, [genoemd, borden]);

  if (!plek) return null;
  const bord = plek.pages.map((p) => borden[p.id]).find(Boolean);
  const label = bord ? t("actie2.op", { bord }) : t("actie2.voorJou");
  return (
    <div ref={box} className="actie-regel" style={{ left: plek.left, top: plek.top }} contentEditable={false} onMouseDown={(e) => e.preventDefault()}>
      <button type="button" className="actie-maak" title={`${t("actie2.maak")} (Ctrl+Enter)`} aria-label={`${t("actie2.maak")}: ${label}`} onClick={() => maak(plek.blockId)}>
        {bord ? <Kanban aria-hidden /> : <ListTodo aria-hidden />} {label} <kbd aria-hidden>Ctrl ↵</kbd>
      </button>
      <Popover label={t("actie2.kiesPlek")} trigger={<ChevronDown aria-hidden />} triggerClassName="actie-plek" width={250}>
        {(close) => <PlekKeuze kies={(id) => (close(), maak(plek.blockId, id))} />}
      </Popover>
    </div>
  );
}
