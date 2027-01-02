"use client";

import "./blocknote.css";
import { loadInBrowser } from "./loadInBrowser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Y from "yjs";
import { ySyncPluginKey, yUndoPluginKey } from "y-prosemirror";
import { Awareness } from "y-protocols/awareness";
import { combineByGroup } from "@blocknote/core";
import { filterSuggestionItems } from "@blocknote/core/extensions";
import { withCollaboration } from "@blocknote/core/yjs";
import { BlockNoteView } from "@blocknote/mantine";
import {
  FormattingToolbar,
  FormattingToolbarController,
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  getFormattingToolbarItems,
  useBlockNoteEditor,
  useComponentsContext,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { CalendarCheck, CalendarDays, ChartColumn, CircleCheckBig, Kanban, ListChecks, MessageSquarePlus, MessageSquare, ListTodo, Users, BatteryMedium, CalendarClock, LayoutTemplate, Megaphone, NotebookPen, NotebookText, FilePlus2, FileText, SquareCheckBig, Table2, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { getMultiColumnSlashMenuItems, multiColumnDropCursor } from "@blocknote/xl-multi-column";
import { useIsDark } from "@/components/ThemeSync";
import { deleteDatabaseRow, findBoardTargets, hubOpPaginaAction, revertFieldsAction, savePageIcon, saveTitle, findMentionTargets, maakVerwezenPaginaAction, makeActionItem, newInlineDatabase, newNotesBlock, pullDocUpdates, pushDocUpdate, trashPageAction, verwijsMenuAction } from "@/app/actions";
import { rememberUndo, showUndoToast, undoAndTell, undoBatch, useUndoScope } from "@/components/UndoLayer";
import { must } from "@/lib/undo-steps";
import { isUndoKey, undoStack, type UndoTarget } from "@/lib/undo-stack";
import type { UndoStep } from "@/lib/undo-model";
import { fromB64, toB64 } from "@/lib/browser-base64";
import { extractText, FRAGMENT, emptyDocSeed, seedEmptyDoc, seedNewLines } from "@/lib/yjs-text";
import { createSaveQueue, type SaveState } from "@/lib/save-queue";
import { t } from "@/lib/teksten";
import { actieregels, heeftActie, kanTodoWorden, leesRegel, MAX_REGEL, type EditorRegel } from "@/lib/actieregel";
import { showToast } from "@/components/Toast";
import { useToetsScope } from "@/components/Toetsen";
import type { VerwijsDoel } from "@/lib/verwijzen-model";
import { ActieBijRegel, ActieInOpmaakbalk, actieToets, type GekozenPlek, type MaakActie } from "./ActieKnop";
import { COMMENT_ON_TEXT, type CommentOnTextDetail } from "@/lib/comment-events";
import { beforeNewVersionReload, isNewVersionError, reloadForNewVersion } from "@/lib/new-version";
import { DB_TEMPLATE_LABELS, type DbTemplate } from "@/lib/db-templates";
import { DatabaseBlockView, editorUser } from "./DatabaseBlock";
import { PageFilterBar } from "./PageFilterBar";

import { pageFilterStore } from "./page-filter-store";
import { bordblokken, liveBoardIds } from "@/lib/page-filter";
import { parseSources } from "@/lib/calendar-settings";
import { TaskChip } from "./TaskChip";
import { VerwijzingKaart } from "./VerwijzingKaart";
import { LabsRegel, useLab } from "@/components/Labs";
import { editorSchema as schema, renderers, type MentionProps } from "./schema";
import { logbookDay } from "./templates";
import { dictionary } from "./woordenboek";
import { eigenStap, stappenTerug } from "./eigen-stap";
import { bewaarLaatsteBord } from "./laatste-bord";
import { createPage } from "@/components/NewPageButton";
import { onEditorFocusRequest } from "@/lib/editor-focus";
import { useLiveTitles } from "@/lib/live-titles";
import { toonKop } from "@/lib/pagina-kop";
import { sjabloon, sjabloonBlokken, sjabloonTitel, teamVan } from "@/lib/paginasjablonen";
import { HUB_DEFS } from "@/lib/hub-templates";
import { SjabloonGalerij, SjabloonVoorstel, type LegePagina, type SjabloonKeuze } from "./Sjablonen";

// Eén import voor de live blokken. Ook op een trage verbinding starten hun
// effecten in dezelfde render en kan board-sources de borden samen ophalen.
const blocks = () => import("./DashboardBlocks");
const CalendarBlockView = loadInBrowser(() => blocks().then(m => m.CalendarBlockView));
const ChartBlockView = loadInBrowser(() => blocks().then(m => m.ChartBlockView));
const WorkBlockView = loadInBrowser(() => blocks().then(m => m.WorkBlockView));

// Icoontjes voor onze eigen menu-items, even groot als die van BlockNote zelf (18 px).
const DB_TEMPLATE_ICONS: Record<DbTemplate, LucideIcon> = {
  leeg: Table2,
  bord: Kanban,
  taken: CalendarCheck,
  todo: ListTodo,
  contentkalender: Megaphone,
  notities: NotebookText,
  projecten: Table2,
};
const menuIcon = (Icon: LucideIcon) => <Icon size={18} />;

// --- Verwijzingen met @ (R28) -------------------------------------------------------------

function MentionChip({ kind, targetId, label }: { kind: string; targetId: string; label: string }) {
  const router = useRouter();
  if (kind === "task") return <TaskChip targetId={targetId} label={label} />;
  if (kind === "page") {
    return (
      <a
        href={`/p/${targetId}`}
        className="mention mention-page"
        data-verwijzing={targetId}
        data-verwijzing-label={label}
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault();
          router.push(`/p/${targetId}`);
        }}
      >
        {label}
      </a>
    );
  }
  return (
    <span className="mention mention-person" contentEditable={false}>
      @{label}
    </span>
  );
}

renderers.mention = (props: MentionProps) => <MentionChip {...props} />;
renderers.database = (props) => <DatabaseBlockView {...props} />;
renderers.chart = (props) => <ChartBlockView {...props} />;
renderers.calendar = (props) => <CalendarBlockView {...props} />;
renderers.work = (props) => <WorkBlockView {...props} />;

// --- Hulpfuncties -------------------------------------------------------------------------

const COLORS = ["#4f7414", "#f68d2e", "#2f7fb5", "#8a4fb5", "#b5422f", "#2f9e8f"];
const colorFor = (name: string) => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

const SAVE_DELAY_MS = 700;
const POLL_MS = 4000;
const POLL_MAX_MS = 15_000;
const REMOTE = "server";
/** Niet-opgeslagen wijzigingen, bewaard vlak voor herladen na een uitrol (per pagina, alleen in dit tabblad). */
const unsavedKey = (pageId: string) => `hb-unsaved:${pageId}`;


// Houd de bewerking van Yjs-documenten bij de editor. Daardoor hoeft de lijst
// de editorcode pas te laden zodra iemand echt een notitie opent.
export interface EditorDocument {
  state: () => Uint8Array;
  text: () => string;
}

export interface PageEditorProps {
  pageId: string;
  initialState: string | null;
  initialUpdatedAt?: string | null;
  editable: boolean;
  userName: string;
  userId: string;
  /** Rustige weergave (notities): geen blokgrepen en geen "Opgeslagen", wel meldingen als opslaan mislukt. */
  compact?: boolean;
  /** Houd de lokale tekst vast totdat alle wijzigingen van deze editor zijn opgeslagen. */
  beginSave?: (id: string) => () => void;
  /** Na elke wijziging (eigen of van anderen); `local` = door jezelf getypt. Voor de live notitielijst. */
  onDocChange?: (doc: EditorDocument, local: boolean) => void;
  /** Alleen op een lege pagina: wat er nodig is om sjablonen voor te stellen (Labs: sjablonen). */
  legePagina?: LegePagina;
  /** De editor is klaar om te focussen en het voorbeeld in de lijst bij te werken. */
  onReady?: (focus: () => void, doc: EditorDocument) => void;
}

export default function PageEditor({ pageId, initialState, initialUpdatedAt, editable, userName, userId, compact, beginSave, onDocChange, onReady, legePagina: nuLeeg }: PageEditorProps) {
  const dark = useIsDark();
  const router = useRouter();
  editorUser.id = userId;
  // `seeded`: het document was leeg en kreeg de vaste beginstand (zie emptyDocSeed); die gaat mee met de eerste
  // keer opslaan, zodat de server hem ook heeft. Elke browser maakt precies dezelfde beginstand, dus twee mensen die
  // tegelijk een lege notitie openen, krijgen geen dubbele tekst meer.
  const { doc, seeded } = useMemo(() => {
    const d = new Y.Doc();
    if (initialState) Y.applyUpdate(d, fromB64(initialState), REMOTE);
    return { doc: d, seeded: seedEmptyDoc(d, REMOTE) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
  const awareness = useMemo(() => new Awareness(doc), [doc]);
  useEffect(() => () => { awareness.destroy(); doc.destroy(); }, [doc, awareness]);
  useEffect(() => editable ? seedNewLines(doc) : undefined, [doc, editable]);

  const uploadFile = useCallback(
    async (file: File) => {
      const form = new FormData();
      form.set("file", file);
      form.set("pageId", pageId);
      const res = await fetch("/api/files", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reden = body.error ?? t("editor.uploadFout");
        showToast(reden, { error: true });
        throw new Error(reden);
      }
      return body.url as string;
    },
    [pageId],
  );

  const editor = useCreateBlockNote(
    withCollaboration({
      schema,
      dictionary,
      dropCursor: multiColumnDropCursor,
      uploadFile: editable ? uploadFile : undefined,
      tables: { splitCells: true, cellBackgroundColor: true, cellTextColor: true, headers: true },
      collaboration: {
        fragment: doc.getXmlFragment(FRAGMENT),
        user: { name: userName, color: colorFor(userName) },
        provider: { awareness },
      },
    }),
    [doc],
  );

  useEffect(() => {
    // y-prosemirror bewaart de selectie bij beforeAllTransactions en herstelt die na de update.
    // Koppel de typcursor aan het teken links. Anders springt hij bij gelijktijdige invoer op
    // dezelfde plek achter de tekst van de ander. Laat selecties en blokken aan de editor over.
    const anchorCursor = (transaction: Y.Transaction) => {
      if (transaction.origin !== REMOTE) return;
      const state = editor.prosemirrorState;
      if (!state.selection.empty) return;
      const selection = ySyncPluginKey.getState(state)?.binding?.beforeTransactionSelection;
      if (!selection?.head) return;
      const pos = Y.createAbsolutePositionFromRelativePosition(selection.head, doc);
      if (!(pos?.type instanceof Y.XmlText)) return;
      const left = Y.createRelativePositionFromTypeIndex(pos.type, pos.index, -1);
      selection.anchor = selection.head = left;
    };
    doc.on("beforeTransaction", anchorCursor);
    return () => doc.off("beforeTransaction", anchorCursor);
  }, [doc, editor]);

  // Wijzigingen doorgeven (notitielijst), en laten weten dat de editor klaar is.
  const documentView = useMemo<EditorDocument>(() => ({
    state: () => Y.encodeStateAsUpdate(doc),
    text: () => extractText(doc),
  }), [doc]);
  const changeRef = useRef(onDocChange);
  changeRef.current = onDocChange;
  useEffect(() => {
    const onAny = (_u: Uint8Array, origin: unknown) => changeRef.current?.(documentView, origin !== REMOTE);
    doc.on("update", onAny);
    return () => doc.off("update", onAny);
  }, [doc, documentView]);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  useEffect(() => {
    readyRef.current?.(() => editor.focus(), documentView);
  }, [editor, documentView]);
  // Enter in de paginatitel (PB-2): de cursor aan het begin van de inhoud.
  useEffect(() => {
    if (!editable) return;
    return onEditorFocusRequest(pageId, () => {
      const first = editor.document[0];
      try {
        if (first) editor.setTextCursorPosition(first, "start");
      } catch {
        // Een blok zonder tekst (bord, afbeelding): dan focust de editor waar hij is.
      }
      editor.focus();
      return true;
    });
  }, [editor, editable, pageId]);

  // --- Opslaan (R29): wijzigingen bundelen en na een korte pauze versturen ----------------
  // De wachtrij (src/lib/save-queue.ts) hoort bij dit document en blijft na sluiten doorwerken tot alles verstuurd is.
  const [saveState, setSaveState] = useState<SaveState>("opgeslagen");
  const lastLocalEdit = useRef(0);
  /**
   * Wat je als laatste met de editor maakte (een to-do of een bord), zolang je daarna niets veranderde. Ctrl+Z haalt dan
   * ook echt de to-do of het bord weg (PB-9), via dezelfde stap als de knop in de melding.
   */
  const netGemaakt = useRef<{ stap: string; inTekst: number } | null>(null);

  const queue = useMemo(() => {
    // Het document was leeg en kreeg de vaste beginstand (zie emptyDocSeed): die gaat mee met de eerste keer opslaan.
    let seedUnsent = seeded;
    const withSeed = (batch: Uint8Array[]) => (seedUnsent ? [emptyDocSeed(), ...batch] : batch);
    let release: (() => void) | undefined;
    const q = createSaveQueue<Uint8Array>({
      delayMs: SAVE_DELAY_MS,
      retryMs: 5000,
      onState: (state) => {
        if (state === "bezig") release ??= beginSave?.(pageId);
        if (state === "opgeslagen") {
          release?.();
          release = undefined;
        }
        setSaveState(state);
      },
      send: async (batch) => {
        await pushDocUpdate(pageId, toB64(Y.mergeUpdates(withSeed(batch))));
        seedUnsent = false;
      },
      // Nieuwe versie op de server: wijzigingen bewaren en herladen; na het laden gaan ze alsnog naar de server.
      onError: (e) => isNewVersionError(e) && reloadForNewVersion(),
    });
    return { q, withSeed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // Na herladen door een nieuwe versie: wat nog niet was opgeslagen, terugzetten. Het gaat dan als gewone wijziging
  // naar de server (Yjs voegt dubbele wijzigingen vanzelf samen).
  useEffect(() => {
    if (!editable) return;
    const saved = sessionStorage.getItem(unsavedKey(pageId));
    if (!saved) return;
    sessionStorage.removeItem(unsavedKey(pageId));
    try {
      const update = fromB64(saved);
      Y.applyUpdate(doc, update, REMOTE);
      queue.q.push(update);
    } catch {
      /* beschadigd: laten voor wat het is */
    }
  }, [doc, editable, pageId, queue]);
  useEffect(
    () =>
      beforeNewVersionReload(() => {
        const unsaved = queue.q.take();
        if (!unsaved.length) return;
        sessionStorage.setItem(unsavedKey(pageId), toB64(Y.mergeUpdates(queue.withSeed(unsaved))));
        // Niet meer vragen "wijzigingen gaan verloren": ze zijn bewaard.
      }),
    [pageId, queue],
  );

  useEffect(() => {
    if (!editable) return;
    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      lastLocalEdit.current = Date.now();
      // Na een eigen wijziging is Ctrl+Z weer gewoon voor de tekst.
      netGemaakt.current = null;
      queue.q.push(update);
    };
    doc.on("update", onUpdate);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (queue.q.size) e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      doc.off("update", onUpdate);
      window.removeEventListener("beforeunload", beforeUnload);
      // Sluiten of naar een andere notitie: meteen versturen, ook als er nog een opslag onderweg is (bug #34).
      void queue.q.flush();
    };
  }, [doc, editable, queue]);

  // --- Wijzigingen van anderen ophalen, en laten zien wie er nog meer is --------------------
  const [others, setOthers] = useState<{ name: string; editing: boolean }[]>([]);
  useEffect(() => {
    // Alleen een ontvangen versie is bekend. Tijdens een eigen opslag kan iemand anders iets wissen.
    let knownUpdatedAt = initialUpdatedAt ?? null;
    // Snel (elke 4 s) als er iemand anders is, er net iets binnenkwam of je zelf typt; anders steeds rustiger, tot
    // 15 s. Dat blijft binnen het venster waarin anderen zien dat je de pagina open hebt (20 s op de server).
    let stopped = false;
    let delay = POLL_MS;
    let fetching = false;
    let invalidated = false;
    let lastPull = -Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped && document.visibilityState === "visible") timer = setTimeout(pull, delay);
    };
    const pull = async () => {
      if (stopped || fetching || document.visibilityState !== "visible") return;
      clearTimeout(timer);
      fetching = true;
      invalidated = false;
      lastPull = Date.now();
      try {
        const res = await pullDocUpdates(
          pageId,
          toB64(Y.encodeStateVector(doc)),
          Date.now() - lastLocalEdit.current < 30_000,
          knownUpdatedAt,
        );
        if (stopped) return;
        if (res.update) Y.applyUpdate(doc, fromB64(res.update), REMOTE);
        if (res.updatedAt && !invalidated) knownUpdatedAt = res.updatedAt;
        setOthers(prev => prev.length === res.others.length &&
          prev.every((p, i) => p.name === res.others[i]!.name && p.editing === res.others[i]!.editing)
          ? prev : res.others);
        const busy = res.others.length > 0 || Boolean(res.update) || Date.now() - lastLocalEdit.current < 60_000;
        delay = busy ? POLL_MS : Math.min(Math.round(delay * 1.5), POLL_MAX_MS);
      } catch (e) {
        if (isNewVersionError(e) && reloadForNewVersion()) return;
        delay = Math.min(delay * 2, POLL_MAX_MS); // volgende keer opnieuw, iets later
      }
      fetching = false;
      // Een wijziging tijdens het ophalen niet kwijtraken. Lees één keer na.
      if (invalidated) void pull();
      else schedule();
    };
    const wake = () => {
      if (document.visibilityState !== "visible") return clearTimeout(timer);
      if (fetching) return;
      delay = POLL_MS;
      // focus en visibilitychange komen vaak samen.
      if (!invalidated && Date.now() - lastPull < 1000) schedule();
      else void pull();
    };
    // De server zette iets in deze pagina (bijvoorbeeld een koppeling, #37): meteen ophalen.
    const poke = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== pageId) return;
      knownUpdatedAt = null;
      invalidated = true;
      wake();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("homebase:doc-changed", poke);
    // Niet direct bij openen opnieuw ophalen: de SSR gaf de nieuwste versie net mee; eerst rustig laten hydrateren.
    timer = setTimeout(pull, !compact && initialUpdatedAt ? 1500 : 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("homebase:doc-changed", poke);
    };
  }, [doc, pageId]);

  const undoVanTekst = useCallback(() => yUndoPluginKey.getState(editor.prosemirrorState)?.undoManager, [editor]);

  // --- Actiepunten (4.4): een regel met een vinkje wordt een to-do of een item ---------------
  type AnyBlock = EditorRegel;
  /**
   * PB-9 (F3): een actiepunt maken is één stap op de stapel. Terugdraaien haalt de to-do of het item weg (naar de
   * prullenbak) en zet de regel terug zoals hij was, als daar nog het chipje van dit actiepunt staat.
   */
  const stappenRef = useRef(0);
  /** Wat er als laatste ontstond: een to-do voor jou, of een item op een bord. */
  const soortRef = useRef<string>("");
  const convertBlock = useCallback(
    async (block: AnyBlock, undo?: UndoTarget, bord?: string): Promise<string | null> => {
      if (heeftActie(block)) return null;
      const line = leesRegel(block);
      if (!line.text.trim()) return t("actie2.leeg");
      if (line.text.trim().length > MAX_REGEL) return t("actie2.teLang");
      // Zelf gekozen waar hij komt: dat gaat voor een bord dat in de regel genoemd is.
      if (bord) line.pages = [bord];
      const r = await makeActionItem(pageId, line).catch(() => ({ ok: false as const, error: "Het actiepunt kon niet gemaakt worden. Probeer het opnieuw." }));
      if (!r.ok) return r.error;
      soortRef.current = r.kind;
      if (r.kind === "item") bewaarLaatsteBord(r.databaseId);
      const before = { type: block.type, props: block.props, content: block.content };
      stappenRef.current += eigenStap(undoVanTekst(), () =>
        editor.updateBlock(block.id, {
          type: "paragraph",
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          content: [{ type: "mention", props: { kind: "task", targetId: r.id, label: r.title } }, " "] as any,
        }),
      );
      rememberUndo(
        {
          label: t("ongedaan2.editor.actiepuntWeg", { titel: r.title || t("item.naamloos") }),
          scope: `pagina:${pageId}`,
          run: async () => {
            await deleteDatabaseRow(r.id);
            try {
              const now = editor.getBlock(block.id) as unknown as AnyBlock | undefined;
              const chip = Array.isArray(now?.content) && (now.content as { type: string; props?: Record<string, string> }[]).some((c) => c.type === "mention" && c.props?.targetId === r.id);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              if (chip) editor.updateBlock(block.id, before as any);
            } catch {
              /* de editor is al dicht: de to-do is wel weg */
            }
            return { restored: 1, skipped: 0 };
          },
        },
        undo,
      );
      return null;
    },
    [editor, pageId, undoVanTekst],
  );

  /**
   * Ctrl+Enter, de knop bij de regel, de opmaakbalk en het menu achter /: deze regel (of alle geselecteerde regels
   * samen, als één stap) wordt een to-do voor jou, of een item op het bord dat je koos of in de regel noemde.
   */
  const convertLines = useCallback<MaakActie>(async (blockId, bord) => {
    const cursor = (blockId ? editor.getBlock(blockId) : editor.getTextCursorPosition().block) as unknown as AnyBlock | undefined;
    if (!cursor) return;
    const regels = actieregels(blockId ? undefined : (editor.getSelection()?.blocks as unknown as AnyBlock[] | undefined), cursor);
    if (!regels.length) {
      if (!heeftActie(cursor)) showToast(t("actie2.leeg"));
      return;
    }
    const parts: UndoStep[] = [];
    if (regels.length === 1) {
      stappenRef.current = 0;
      const error = await convertBlock(regels[0]!, parts, bord);
      if (error) showToast(error, { error: true });
      else if (parts[0]) {
        const stap = rememberUndo(parts[0]);
        if (stap) netGemaakt.current = { stap, inTekst: stappenRef.current };
        showUndoToast(t(soortRef.current === "item" ? "ongedaan2.editor.itemGemaakt" : "ongedaan2.editor.gemaakt1"), stap);
      }
      return;
    }
    await convertMany(regels, bord);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- convertMany staat hieronder en hangt van hetzelfde af
  }, [editor, convertBlock]);
  const convertAllOpen = useCallback(async () => {
    const open: AnyBlock[] = [];
    const walk = (blocks: AnyBlock[]) => {
      for (const b of blocks) {
        if (b.type === "checkListItem" && b.props.checked !== true) open.push(b);
        walk(b.children ?? []);
      }
    };
    walk(editor.document as unknown as AnyBlock[]);
    if (!open.length) return showToast(t("actie2.geenVinkjes"));
    await convertMany(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, convertBlock]);
  const convertMany = useCallback(async (open: AnyBlock[], bord?: string) => {
    const errors: string[] = [];
    let made = 0;
    stappenRef.current = 0;
    // Alles samen één stap (F3).
    const { stepId, bucket } = undoBatch(t("ongedaan2.editor.actiepuntenWeg", { n: open.length }), () => undefined, { keepOpen: true, scope: `pagina:${pageId}` });
    for (const b of open) {
      const error = await convertBlock(b, bucket, bord);
      if (error) errors.push(error);
      else made++;
    }
    if (made && stepId) netGemaakt.current = { stap: stepId, inTekst: stappenRef.current };
    const gemaakt = made === 1 ? t(soortRef.current === "item" ? "ongedaan2.editor.itemGemaakt" : "ongedaan2.editor.gemaakt1") : t("ongedaan2.editor.gemaakt", { n: made });
    // Ging het bij een paar regels mis, dan staat dat in dezelfde melding, naast Ongedaan maken voor de rest.
    const mis = errors.length ? t("actie2.nietGelukt", { n: errors.length, reden: [...new Set(errors)].join(" ") }) : "";
    if (made) showUndoToast(mis ? `${gemaakt}. ${mis}` : gemaakt, stepId);
    else if (mis) showToast(mis, { error: true });
    if (!made && stepId) undoStack().drop(stepId);
  }, [convertBlock, pageId]);
  // Ctrl+Enter (Cmd+Enter) op elke regel met tekst: maak er een to-do van. In code en tabellen blijft het de gewone toets.
  // En Ctrl+Z meteen nadat je iets maakte: de regel terug zoals hij was, én de to-do of het bord weg.
  const gekozenPlek = useRef<GekozenPlek>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  useToetsScope("pagina", editable && !compact);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !editable) return;
    const onKey = (e: KeyboardEvent) => {
      const net = netGemaakt.current;
      if (net && isUndoKey(e) && (e.target as Element).closest?.(".bn-editor") && undoStack().list().some((x) => x.id === net.stap)) {
        e.preventDefault();
        e.stopPropagation();
        stappenTerug(undoVanTekst(), net.inTekst);
        netGemaakt.current = null;
        void undoAndTell(net.stap);
        return;
      }
      if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const block = editor.getTextCursorPosition().block as unknown as AnyBlock;
      if (block.type === "codeBlock" || !Array.isArray(block.content)) return;
      e.preventDefault();
      e.stopPropagation();
      void convertLines(null, gekozenPlek.current?.blockId === block.id ? gekozenPlek.current.bord : undefined);
    };
    el.addEventListener("keydown", onKey, true);
    return () => el.removeEventListener("keydown", onKey, true);
  }, [editor, editable, convertLines, undoVanTekst]);

  // --- Sjablonen (Labs) ----------------------------------------------------------------------
  // De server ververst halverwege (titel, icoon) en noemt de pagina dan al gevuld. Haal je het sjabloon weer weg, dan
  // moeten de voorstellen terugkomen; of ze te zien zijn, regelt globals.css met wat er nu op de pagina staat.
  const [legePagina, setLegePagina] = useState(nuLeeg);
  if (nuLeeg && !legePagina) setLegePagina(nuLeeg);
  const metSjablonen = useLab("sjablonen") && editable && !compact;
  const [galerij, setGalerij] = useState(false);
  const [sjabloonBezig, setSjabloonBezig] = useState(false);
  const titelNu = useLiveTitles()(pageId, legePagina?.titel ?? "");
  useUndoScope(`pagina:${pageId}`, {});
  // Ctrl+K, Nieuwe pagina uit een sjabloon: de pagina opent meteen met de galerij.
  useEffect(() => {
    if (!metSjablonen || window.location.hash !== "#sjablonen") return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setGalerij(true);
  }, [metSjablonen]);

  /**
   * Een sjabloon op deze pagina, als één stap. Een lege pagina krijgt ook de titel en het icoon, als die er nog niet
   * zijn; staat er al iets, dan komt het sjabloon na de cursor. Terugdraaien haalt alleen weg wat je niet hebt aangepast.
   */
  const gebruikSjabloon = async (keuze: SjabloonKeuze) => {
    if (sjabloonBezig) return;
    const naam = keuze.soort === "pagina" ? sjabloon(keuze.id).naam : HUB_DEFS[keuze.id].name;
    const icoon = keuze.soort === "pagina" ? sjabloon(keuze.id).icoon : HUB_DEFS[keuze.id].icon;
    const titel = keuze.soort === "pagina" ? sjabloonTitel(keuze.id) : naam;
    let blokken: unknown[];
    let borden: string[] = [];
    if (keuze.soort === "pagina") blokken = sjabloonBlokken(keuze.id);
    else {
      setSjabloonBezig(true);
      const r = await hubOpPaginaAction(pageId, keuze.id).catch(() => null);
      setSjabloonBezig(false);
      if (!r?.ok) return showToast(r?.error ?? t("sjablonen.fout"), { error: true });
      ({ blokken, borden } = r);
    }
    setGalerij(false);

    const isLeeg = (b: AnyBlock) => Array.isArray(b.content) && !b.content.length && !b.children?.length;
    const alles = editor.document as unknown as AnyBlock[];
    const paginaLeeg = alles.every(isLeeg);
    const bij = editor.getTextCursorPosition().block;
    let gezet: { id: string }[] = [];
    const inTekst = eigenStap(undoVanTekst(), () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const nieuw = blokken as any;
      if (paginaLeeg) gezet = editor.replaceBlocks(editor.document, nieuw).insertedBlocks;
      else if (isLeeg(bij as unknown as AnyBlock)) gezet = editor.replaceBlocks([bij], nieuw).insertedBlocks;
      else gezet = editor.insertBlocks(nieuw, bij, "after");
    });
    const zoals = new Map(gezet.map((b) => [b.id, JSON.stringify(editor.getBlock(b.id))]));

    const metTitel = paginaLeeg && legePagina && !titelNu.trim() ? titel : null;
    const metIcoon = Boolean(paginaLeeg && legePagina && !legePagina.icoon && !document.querySelector(".page-icon"));
    const verderTypen = metTitel?.endsWith(" ") ?? false;
    if (metTitel) {
      toonKop({ pageId, titel: metTitel, cursor: verderTypen });
      saveTitle(pageId, metTitel.trim()).catch(() => showToast(t("sjablonen.fout"), { error: true }));
    }
    if (metIcoon) {
      toonKop({ pageId, icoon });
      savePageIcon(pageId, icoon).catch(() => toonKop({ pageId, icoon: null }));
    }
    if (!verderTypen) {
      const invullen = (editor.document as unknown as AnyBlock[]).find((b) => zoals.has(b.id) && isLeeg(b));
      if (invullen) editor.setTextCursorPosition(invullen.id, "start");
      editor.focus();
    }

    const stap = rememberUndo({
      label: t("sjablonen.weg", { naam }),
      scope: `pagina:${pageId}`,
      needsScope: true,
      run: async () => {
        for (const id of borden) await must(trashPageAction(id));
        const weg = [...zoals].filter(([id, was]) => { const b = editor.getBlock(id); return b && JSON.stringify(b) === was; }).map(([id]) => id);
        const over = [...zoals.keys()].filter((id) => editor.getBlock(id)).length - weg.length;
        if (weg.length) editor.removeBlocks(weg);
        let anders = over;
        if (metTitel) {
          const r = await revertFieldsAction({ rowId: pageId, before: { title: "", props: {} }, after: { title: metTitel.trim(), props: {} } });
          if (r.patch?.title !== undefined) toonKop({ pageId, titel: r.patch.title });
          else anders++;
        }
        if (metIcoon && document.querySelector(".page-icon")?.textContent === icoon) {
          toonKop({ pageId, icoon: null });
          await savePageIcon(pageId, null);
        }
        return { restored: 1, skipped: anders };
      },
    });
    if (stap) netGemaakt.current = { stap, inTekst };
    showUndoToast(t("sjablonen.gevuld", { naam }), stap);
  };

  // --- Menu's -------------------------------------------------------------------------------
  const slashItems = useCallback(
    async (query: string) => {
      const insertAfterCursor = (blocks: unknown[]) => {
        const at = editor.getTextCursorPosition().block;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return editor.insertBlocks(blocks as any, at, "after");
      };
      /**
       * PB-9 (F3): een nieuw bord midden op de pagina is ook een subpagina. Ongedaan maken haalt het blok weg en zet het
       * bord in de prullenbak (daar nog 30 dagen terug te zetten). Ctrl+Z meteen erna doet hetzelfde.
       */
      const insertBoard = (databaseId: string) => {
        let block: { id: string } | undefined;
        const inTekst = eigenStap(undoVanTekst(), () => ([block] = insertAfterCursor([{ type: "database", props: { databaseId } }])));
        const stap = rememberUndo({
          label: t("ongedaan2.editor.bordWeg"),
          scope: `pagina:${pageId}`,
          run: async () => {
            await must(trashPageAction(databaseId));
            try {
              if (block && editor.getBlock(block.id)) editor.removeBlocks([block.id]);
            } catch {
              /* de editor is al dicht */
            }
            return { restored: 1, skipped: 0 };
          },
        });
        if (stap) netGemaakt.current = { stap, inTekst };
        showUndoToast(t("ongedaan2.editor.bordGemaakt"), stap);
      };
      const maakBord = async (template: DbTemplate) => {
        try {
          insertBoard(await newInlineDatabase(pageId, template));
        } catch {
          showToast(t("slash.bordFout"), { error: true });
        }
      };
      const dbItem = (template: DbTemplate, aliases: string[]): DefaultReactSuggestionItem => ({
        // Elke titel is uniek: het menu gebruikt hem als sleutel, en twee keer "Bord" liet spookregels staan (PB-5).
        title: template === "leeg" ? t("slash.leegBord.titel") : t("slash.sjabloon", { naam: DB_TEMPLATE_LABELS[template] }),
        subtext: template === "leeg" ? t("slash.leegBord.uitleg") : t("slash.sjabloon.uitleg"),
        group: t("slash.groep.borden"),
        icon: menuIcon(DB_TEMPLATE_ICONS[template]),
        aliases: ["database", "tabel", "kalender", ...aliases],
        onItemClick: () => maakBord(template),
      });
      const werkblok = (kind: "person" | "workload" | "battery" | "deadlines" | "updates", title: string, group: string): DefaultReactSuggestionItem => ({
        title,
        subtext: t(`werkblok.menu.${kind}`),
        group,
        icon: menuIcon({ person: ListTodo, workload: Users, battery: BatteryMedium, deadlines: CalendarClock, updates: MessageSquare }[kind]),
        aliases: ["dashboard", "widget", "werkblok", ...t(`werkblok.zoek.${kind}`).split(" ")],
        onItemClick: () => insertAfterCursor([{ type: "work", props: { kind } }]),
      });
      // Eerst wat Homebase bijzonder maakt (PB-6), daarna de gewone tekstblokken, daarna de rest.
      const eerst: DefaultReactSuggestionItem[] = [
        {
          title: t("slash.bord.titel"),
          subtext: t("slash.bord.uitleg"),
          group: t("slash.groep.eerst"),
          icon: menuIcon(DB_TEMPLATE_ICONS.bord),
          aliases: ["bord", "board", "monday", "project", "projecten", "planning"],
          onItemClick: () => maakBord("bord"),
        },
        {
          title: t("slash.kalender"),
          subtext: t("slash.kalender.uitleg"),
          group: t("slash.groep.eerst"),
          icon: menuIcon(CalendarDays),
          aliases: ["agenda", "calendar", "dashboard", "widget", "planning", "deadlines"],
          onItemClick: () => insertAfterCursor([{ type: "calendar", props: {} }]),
        },
        werkblok("deadlines", t("slash.deadlines"), t("slash.groep.eerst")),
        {
          title: t("slash.todo"),
          subtext: t("slash.todo.uitleg"),
          badge: actieToets(),
          group: t("slash.groep.eerst"),
          icon: menuIcon(CircleCheckBig),
          aliases: ["todo", "taak", "actiepunt", "actie", "item", "maak taak"],
          onItemClick: () => {
            const block = editor.getTextCursorPosition().block as unknown as AnyBlock;
            // Op een lege regel eerst een vinkje om achter te typen; daar staat het chipje dan vanzelf.
            if (Array.isArray(block.content) && !kanTodoWorden(block) && !heeftActie(block)) editor.updateBlock(block.id, { type: "checkListItem" });
            else void convertLines(null);
          },
        },
        {
          title: t("slash.subpagina"),
          subtext: t("slash.subpagina.uitleg"),
          group: t("slash.groep.eerst"),
          icon: menuIcon(FilePlus2),
          aliases: ["pagina", "nieuwe pagina", "page", "subpage"],
          onItemClick: () => createPage({ parentId: pageId }, (href) => router.push(href)),
        },
        ...(metSjablonen
          ? [{
              title: t("slash.sjabloonGalerij"),
              subtext: t("slash.sjabloonGalerij.uitleg"),
              group: t("slash.groep.eerst"),
              icon: menuIcon(LayoutTemplate),
              aliases: ["sjabloon", "sjablonen", "template", "notulen", "briefing", "werkinstructie", "vergadering", "plan"],
              onItemClick: () => setGalerij(true),
            }]
          : []),
      ];
      const rest: DefaultReactSuggestionItem[] = [
        dbItem("taken", ["taken", "planning", "agenda"]),
        dbItem("todo", ["todo", "to do", "taken"]),
        dbItem("contentkalender", ["content", "social", "posts"]),
        {
          title: t("slash.notities"),
          subtext: t("slash.notities.uitleg"),
          group: t("slash.groep.borden"),
          icon: menuIcon(NotebookPen),
          aliases: ["notities", "notes", "ticktick", "mijn notities"],
          onItemClick: async () => {
            try {
              const { databaseId, viewId } = await newNotesBlock();
              insertAfterCursor([{ type: "database", props: { databaseId, viewId } }]);
            } catch {
              showToast(t("slash.notitiesFout"), { error: true });
            }
          },
        },
        dbItem("notities", ["notities"]),
        dbItem("leeg", ["leeg"]),
        {
          title: t("slash.grafiek"),
          subtext: t("slash.grafiek.uitleg"),
          group: t("slash.groep.borden"),
          icon: menuIcon(ChartColumn),
          aliases: ["grafiek", "dashboard", "diagram", "chart", "taart", "staaf", "widget"],
          onItemClick: () => insertAfterCursor([{ type: "chart", props: {} }]),
        },
        ...(["person", "workload", "battery", "updates"] as const).map((kind) => werkblok(kind, t(`werkblok.soort.${kind}`), t("slash.groep.borden"))),
        {
          title: t("slash.actiepunten"),
          subtext: t("slash.actiepunten.uitleg"),
          group: t("slash.groep.tekst"),
          icon: menuIcon(ListChecks),
          aliases: ["actiepunten", "taken", "omzetten", "notulen", "acties"],
          onItemClick: () => void convertAllOpen(),
        },
        {
          title: t("slash.logboekdag"),
          subtext: t("slash.logboekdag.uitleg"),
          group: t("slash.groep.tekst"),
          icon: menuIcon(NotebookPen),
          aliases: ["logboek", "dag", "vandaag", "datum"],
          onItemClick: () => insertAfterCursor(logbookDay()),
        },
        {
          title: t("slash.vandaag"),
          group: t("slash.groep.tekst"),
          icon: menuIcon(CalendarDays),
          aliases: ["datum", "vandaag", "today"],
          onItemClick: () =>
            editor.insertInlineContent(new Date().toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" }) + " "),
        },
      ];
      return filterSuggestionItems(
        combineByGroup(eerst, getDefaultReactSlashMenuItems(editor), getMultiColumnSlashMenuItems(editor), rest),
        query,
      );
    },
    [editor, pageId, router, convertLines, convertAllOpen, undoVanTekst, metSjablonen],
  );

  const mentionItems = useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      // Op een regel met een vinkje (een actiepunt in wording) kan elke collega eigenaar worden.
      const action = editor.getTextCursorPosition().block.type === "checkListItem";
      const { pages, people } = await findMentionTargets(query, pageId, { anyone: action });
      const insert = (kind: "page" | "person" | "task", targetId: string, label: string) => () =>
        editor.insertInlineContent([{ type: "mention", props: { kind, targetId, label } }, " "]);
      return [
        // Een rij (taak of item) wordt een live chip met vinkje en status; de rest een gewone verwijzing.
        ...pages.map((p) => ({
          title: p.title,
          subtext: p.kind === "row" ? t("verwijzen.itemOp", { plek: p.boardTitle ?? p.spaceName }) : p.spaceName,
          group: t("verwijzen.paginas"),
          onItemClick: insert(p.kind === "row" ? "task" : "page", p.id, p.title),
        })),
        ...people.map((p) => ({
          title: p.name,
          subtext: t(action ? "verwijzen.wordtEigenaar" : "verwijzen.krijgtMelding"),
          group: t(action ? "verwijzen.collegas" : "verwijzen.collegasHier"),
          onItemClick: insert("person", p.id, p.name),
        })),
      ];
    },
    [editor, pageId],
  );

  // Slim verwijzen (Labs): hetzelfde menu achter @ en [[, met wat recent is en als laatste een nieuwe pagina.
  const slim = useLab("slim-verwijzen");
  const slimItems = useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      const action = editor.getTextCursorPosition().block.type === "checkListItem";
      const menu = await verwijsMenuAction(query.slice(0, 100), pageId, action);
      const voegIn = (kind: "page" | "person" | "task" | "team", targetId: string, label: string) =>
        editor.insertInlineContent([{ type: "mention", props: { kind, targetId, label } }, " "]);
      const doel = (group: string) => (p: VerwijsDoel): DefaultReactSuggestionItem => ({
        title: p.title,
        subtext: p.kind === "row" ? t("verwijzen.itemOp", { plek: p.boardTitle ?? p.spaceName }) : p.spaceName,
        group,
        icon: menuIcon(p.kind === "row" ? SquareCheckBig : p.kind === "database" ? Table2 : FileText),
        onItemClick: () => voegIn(p.kind === "row" ? "task" : "page", p.id, p.title),
      });
      const paginas = [...menu.recent.map(doel(t("verwijzen.recent"))), ...menu.ruimte.map(doel(t("verwijzen.dezeRuimte"))), ...menu.pages.map(doel(t("verwijzen.paginas")))];
      const mensen = menu.people.map((p) => ({
        title: p.name,
        subtext: t(action ? "verwijzen.wordtEigenaar" : "verwijzen.krijgtMelding"),
        group: t(action ? "verwijzen.collegas" : "verwijzen.collegasHier"),
        icon: menuIcon(UserRound),
        onItemClick: () => voegIn("person", p.id, p.name),
      }));
      const teams = menu.teams.map((x) => ({
        title: x.name,
        subtext: x.members === 1 ? t("verwijzen.teamMeldingEen") : t("verwijzen.teamMelding", { n: x.members }),
        group: t("verwijzen.teams"),
        icon: menuIcon(UsersRound),
        onItemClick: () => voegIn("team", x.id, x.name),
      }));
      const { nieuw } = menu;
      return [
        ...(action ? [...mensen, ...paginas] : [...paginas, ...mensen, ...teams]),
        ...(nieuw ? [{
          title: t("verwijzen.nieuw", { titel: nieuw.titel }),
          subtext: t("verwijzen.nieuwIn", { plek: nieuw.plek }),
          group: t("verwijzen.nieuwKop"),
          icon: menuIcon(FilePlus2),
          onItemClick: () => {
            // De plek in de tekst vasthouden: je kunt verder typen terwijl de pagina gemaakt wordt.
            const blok = editor.getTextCursorPosition().block.id;
            void maakVerwezenPaginaAction(pageId, nieuw.titel).then((r) => {
              if (!r.ok) return showToast(r.error, { error: true });
              if (editor.getBlock(blok) && editor.getTextCursorPosition().block.id !== blok) editor.setTextCursorPosition(blok, "end");
              voegIn("page", r.id, r.title);
              const id = rememberUndo({
                label: t("verwijzen.gemaaktTerug", { titel: r.title }),
                run: async () => {
                  await must(trashPageAction(r.id));
                  const eigen = (b: unknown): boolean => Boolean(b && typeof b === "object" && (b as { type?: string; props?: { targetId?: string } }).type === "mention" && (b as { props?: { targetId?: string } }).props?.targetId === r.id);
                  editor.forEachBlock((b) => {
                    const inhoud = b.content as unknown;
                    if (Array.isArray(inhoud) && inhoud.some(eigen)) editor.updateBlock(b, { content: inhoud.filter((x) => !eigen(x)) as never });
                    return true;
                  });
                  return { restored: 1, skipped: 0 };
                },
              });
              showUndoToast(t("verwijzen.gemaakt", { titel: r.title, plek: r.plek }), id, {});
            }, () => showToast(t("verzetten.nietGelukt"), { error: true }));
          },
        }] : []),
      ];
    },
    [editor, pageId],
  );
  /** De verwijzing direct naast de cursor (of die geselecteerd is), voor de kaart met Ctrl of Cmd. */
  const naastCursor = useCallback((): string | null => {
    const sel = editor.prosemirrorState.selection;
    const node = "node" in sel ? (sel as unknown as { node: typeof sel.$from.nodeAfter }).node : null;
    for (const n of [node, sel.$from.nodeBefore, sel.$from.nodeAfter]) if (n?.type.name === "mention" && n.attrs.kind !== "person" && n.attrs.kind !== "team") return n.attrs.targetId as string;
    return null;
  }, [editor]);

  // # : een bord noemen, voor een actiepunt dat een item moet worden.
  const boardItems = useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      const boards = await findBoardTargets(query);
      return boards.map((b) => ({
        title: b.title,
        subtext: t(b.isBoard ? "slash.isBord" : "slash.isTabel"),
        group: t("slash.groep.borden"),
        icon: menuIcon(b.isBoard ? Kanban : Table2),
        onItemClick: () => editor.insertInlineContent([{ type: "mention", props: { kind: "page", targetId: b.id, label: b.title } }, " "]),
      }));
    },
    [editor],
  );

  // Kopregel van een dashboardpagina (4.8 punt 4): alleen als er live blokken op de pagina staan.
  const [live, setLive] = useState<ReturnType<typeof liveBoardIds>>({ ids: [], calendars: 0, live: 0 });
  useEffect(() => {
    if (compact) return;
    pageFilterStore.open(pageId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scan = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const next = liveBoardIds(editor.document as unknown[]);
        pageFilterStore.zetBordblokken(pageId, bordblokken(editor.document as unknown[]));
        setLive((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
      }, 250);
    };
    scan();
    doc.on("update", scan);
    return () => {
      clearTimeout(timer);
      doc.off("update", scan);
      pageFilterStore.close(pageId);
    };
  }, [compact, pageId, doc, editor]);
  /** Een bord in alle kalenders van de pagina zetten. Geeft een probleem terug, of null als het gelukt is. */
  const addBoardToCalendars = useCallback(
    (databaseId: string): string | null => {
      let added = 0;
      let full = 0;
      const walk = (blocks: AnyBlock[]) => {
        for (const b of blocks) {
          if (b.type === "calendar") {
            const sources = parseSources(String(b.props.sources ?? "[]"));
            if (sources.some((x) => x.databaseId === databaseId)) continue;
            if (sources.length >= 10) {
              full++;
              continue;
            }
            editor.updateBlock(b.id, { props: { sources: JSON.stringify([...sources, { databaseId }]) } as never });
            added++;
          }
          walk(b.children ?? []);
        }
      };
      walk(editor.document as unknown as AnyBlock[]);
      return added || !full ? null : t("paginafilter.bordVol");
    },
    [editor],
  );

  // Eén vaste component: anders wordt de balk bij elke keer opslaan opnieuw gemaakt, en valt een open menu erin dicht.
  const Opmaakbalk = useCallback(() => (
    <FormattingToolbar>
      {...getFormattingToolbarItems()}
      {editable && <ActieInOpmaakbalk key="hb-actie" maak={convertLines} />}
      <CommentOnSelectionButton key="hb-comment" pageId={pageId} />
    </FormattingToolbar>
  ), [editable, convertLines, pageId]);

  const someoneEditing = others.filter((o) => o.editing);
  const presence = t(someoneEditing.length === 1 ? "editor.bewerktMee" : "editor.bewerkenMee", {
    namen: someoneEditing.map((o) => o.name).join(", "),
  });

  return (
    <div ref={wrapRef} className={"editor-wrap" + (compact ? " editor-compact" : "")}>
      <div className="editor-status" aria-live="polite">
        {someoneEditing.length > 0 && (
          <span className="presence" title={presence}>
            <span>{presence}</span>
          </span>
        )}
        {editable && (
          <span className={"save " + saveState}>
            {saveState === "opgeslagen" && !compact && "Opgeslagen"}
            {saveState === "bezig" && !compact && "Opslaan…"}
            {saveState === "fout" && "Niet opgeslagen. Ik probeer het opnieuw…"}
          </span>
        )}
      </div>
      {slim && editable && !compact && <LabsRegel flag="slim-verwijzen" />}
      {!compact && live.live > 0 && <PageFilterBar boardIds={live.ids} canAddBoard={editable && live.calendars > 0} onAddBoard={addBoardToCalendars} />}
      <BlockNoteView theme={dark ? "dark" : "light"} editor={editor} editable={editable} slashMenu={false} formattingToolbar={false} sideMenu={!compact} className="editor">
        <FormattingToolbarController formattingToolbar={Opmaakbalk} />
        <SuggestionMenuController triggerCharacter="/" getItems={slashItems} />
        <SuggestionMenuController triggerCharacter="@" getItems={slim ? slimItems : mentionItems} />
        {slim && <SuggestionMenuController triggerCharacter="[[" getItems={slimItems} />}
        <SuggestionMenuController triggerCharacter="#" getItems={boardItems} />
        {editable && <ActieBijRegel pageId={pageId} wrap={wrapRef} maak={convertLines} gekozen={gekozenPlek} />}
      </BlockNoteView>
      {metSjablonen && legePagina && <SjabloonVoorstel pageId={pageId} pagina={legePagina} kies={(k) => void gebruikSjabloon(k)} alles={() => setGalerij(true)} />}
      {galerij && <SjabloonGalerij team={teamVan(legePagina?.plek ?? [])} bezig={sjabloonBezig} kies={(k) => void gebruikSjabloon(k)} sluit={() => setGalerij(false)} />}
      {slim && <VerwijzingKaart wrap={wrapRef} naastCursor={naastCursor} />}
    </div>
  );
}

/** Knop in de opmaakbalk: reageren op de geselecteerde tekst. */
function CommentOnSelectionButton({ pageId }: { pageId: string }) {
  const Components = useComponentsContext();
  const editor = useBlockNoteEditor();
  if (!Components) return null;
  return (
    <Components.FormattingToolbar.Button
      mainTooltip="Reageren op deze tekst"
      label="Reageren"
      icon={<MessageSquarePlus size={16} />}
      onClick={() => {
        const quote = editor.getSelectedText().replace(/\s+/g, " ").trim().slice(0, 500);
        if (!quote) return;
        window.dispatchEvent(new CustomEvent<CommentOnTextDetail>(COMMENT_ON_TEXT, { detail: { pageId, quote } }));
      }}
    />
  );
}
