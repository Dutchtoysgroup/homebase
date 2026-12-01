"use client";

import "@blocknote/mantine/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { combineByGroup } from "@blocknote/core";
import { filterSuggestionItems } from "@blocknote/core/extensions";
import { withCollaboration } from "@blocknote/core/yjs";
import * as coreLocales from "@blocknote/core/locales";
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
import { CalendarCheck, CalendarDays, ChartColumn, Kanban, MessageSquarePlus, ListTodo, Megaphone, NotebookPen, NotebookText, Table2, type LucideIcon } from "lucide-react";
import { getMultiColumnSlashMenuItems, locales as multiColumnLocales, multiColumnDropCursor } from "@blocknote/xl-multi-column";
import { findMentionTargets, newInlineDatabase, newNotesBlock, pullDocUpdates, pushDocUpdate, claimTemplate } from "@/app/actions";
import { FRAGMENT } from "@/lib/yjs-text";
import { COMMENT_ON_TEXT, type CommentOnTextDetail } from "@/lib/comment-events";
import { beforeNewVersionReload, isNewVersionError, reloadForNewVersion } from "@/lib/new-version";
import { DB_TEMPLATE_LABELS, type DbTemplate } from "@/lib/db-templates";
import { DatabaseBlockView, editorUser } from "./DatabaseBlock";
import { ChartBlockView } from "./ChartBlock";
import { editorSchema as schema, renderers, type MentionProps } from "./schema";
import { logbookDay, templateBlocks, type TemplateName } from "./templates";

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
  if (kind === "page") {
    return (
      <a
        href={`/p/${targetId}`}
        className="mention mention-page"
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

const dictionary = { ...coreLocales.nl, multi_column: multiColumnLocales.nl };

// --- Hulpfuncties -------------------------------------------------------------------------

const toB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const COLORS = ["#4f7414", "#f68d2e", "#2f7fb5", "#8a4fb5", "#b5422f", "#2f9e8f"];
const colorFor = (name: string) => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

const SAVE_DELAY_MS = 700;
const POLL_MS = 4000;
const POLL_MAX_MS = 15_000;
const REMOTE = "server";
/** Niet-opgeslagen wijzigingen, bewaard vlak voor herladen na een uitrol (per pagina, alleen in dit tabblad). */
const unsavedKey = (pageId: string) => `hb-unsaved:${pageId}`;

type SaveState = "opgeslagen" | "bezig" | "fout";

export interface PageEditorProps {
  pageId: string;
  initialState: string | null;
  editable: boolean;
  userName: string;
  userId: string;
  /** Sjabloonpagina die nog gevuld moet worden (alleen voor wie mag bewerken). */
  template: { name: TemplateName; refs: Record<string, string> } | null;
  /** Rustige weergave (notities): geen blokgrepen en geen "Opgeslagen", wel meldingen als opslaan mislukt. */
  compact?: boolean;
  /** Na elke wijziging (eigen of van anderen); `local` = door jezelf getypt. Voor de live notitielijst. */
  onDocChange?: (doc: Y.Doc, local: boolean) => void;
  /** De editor is klaar: om de cursor erin te zetten. */
  onReady?: (focus: () => void) => void;
}

export default function PageEditor({ pageId, initialState, editable, userName, userId, template, compact, onDocChange, onReady }: PageEditorProps) {
  editorUser.id = userId;
  const doc = useMemo(() => {
    const d = new Y.Doc();
    if (initialState) Y.applyUpdate(d, fromB64(initialState), REMOTE);
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
  const awareness = useMemo(() => new Awareness(doc), [doc]);
  useEffect(() => () => { awareness.destroy(); doc.destroy(); }, [doc, awareness]);

  const uploadFile = useCallback(
    async (file: File) => {
      const form = new FormData();
      form.set("file", file);
      form.set("pageId", pageId);
      const res = await fetch("/api/files", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        alertOnce(body.error ?? "Uploaden is niet gelukt.");
        throw new Error(body.error ?? "Upload mislukt");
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

  // Wijzigingen doorgeven (notitielijst), en laten weten dat de editor klaar is.
  const changeRef = useRef(onDocChange);
  changeRef.current = onDocChange;
  useEffect(() => {
    const onAny = (_u: Uint8Array, origin: unknown) => changeRef.current?.(doc, origin !== REMOTE);
    doc.on("update", onAny);
    return () => doc.off("update", onAny);
  }, [doc]);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  useEffect(() => {
    readyRef.current?.(() => editor.focus());
  }, [editor]);

  // --- Opslaan (R29): wijzigingen bundelen en na een korte pauze versturen ----------------
  const [saveState, setSaveState] = useState<SaveState>("opgeslagen");
  const pending = useRef<Uint8Array[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushing = useRef(false);
  const lastLocalEdit = useRef(0);

  const flush = useCallback(async () => {
    if (flushing.current || !pending.current.length) return;
    flushing.current = true;
    const batch = pending.current;
    pending.current = [];
    setSaveState("bezig");
    try {
      await pushDocUpdate(pageId, toB64(Y.mergeUpdates(batch)));
      setSaveState(pending.current.length ? "bezig" : "opgeslagen");
    } catch (e) {
      pending.current = [...batch, ...pending.current];
      // Nieuwe versie op de server: wijzigingen bewaren en herladen; na het laden gaan ze alsnog naar de server.
      if (isNewVersionError(e) && reloadForNewVersion()) return;
      setSaveState("fout");
      timer.current = setTimeout(() => void flush(), 5000);
    } finally {
      flushing.current = false;
      if (pending.current.length && !timer.current) timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    }
  }, [pageId]);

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
      pending.current.push(update);
      setSaveState("bezig");
      timer.current = setTimeout(() => {
        timer.current = null;
        void flush();
      }, SAVE_DELAY_MS);
    } catch {
      /* beschadigd: laten voor wat het is */
    }
  }, [doc, editable, pageId, flush]);
  useEffect(
    () =>
      beforeNewVersionReload(() => {
        if (!pending.current.length) return;
        sessionStorage.setItem(unsavedKey(pageId), toB64(Y.mergeUpdates(pending.current)));
        // Niet meer vragen "wijzigingen gaan verloren": ze zijn bewaard.
        pending.current = [];
      }),
    [pageId],
  );

  useEffect(() => {
    if (!editable) return;
    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      pending.current.push(update);
      lastLocalEdit.current = Date.now();
      setSaveState("bezig");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void flush();
      }, SAVE_DELAY_MS);
    };
    doc.on("update", onUpdate);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (pending.current.length) e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      doc.off("update", onUpdate);
      window.removeEventListener("beforeunload", beforeUnload);
      if (timer.current) clearTimeout(timer.current);
      void flush();
    };
  }, [doc, editable, flush]);

  // --- Wijzigingen van anderen ophalen, en laten zien wie er nog meer is --------------------
  const [others, setOthers] = useState<{ name: string; editing: boolean }[]>([]);
  useEffect(() => {
    // Snel (elke 4 s) als er iemand anders is, er net iets binnenkwam of je zelf typt; anders steeds rustiger, tot
    // 15 s. Dat blijft binnen het venster waarin anderen zien dat je de pagina open hebt (20 s op de server).
    let stopped = false;
    let delay = POLL_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(pull, delay);
    };
    const pull = async () => {
      if (stopped) return;
      if (document.visibilityState !== "visible") return schedule();
      try {
        const res = await pullDocUpdates(pageId, toB64(Y.encodeStateVector(doc)), Date.now() - lastLocalEdit.current < 30_000);
        if (stopped) return;
        if (res.update) Y.applyUpdate(doc, fromB64(res.update), REMOTE);
        setOthers(res.others);
        const busy = res.others.length > 0 || Boolean(res.update) || Date.now() - lastLocalEdit.current < 60_000;
        delay = busy ? POLL_MS : Math.min(Math.round(delay * 1.5), POLL_MAX_MS);
      } catch (e) {
        if (isNewVersionError(e) && reloadForNewVersion()) return;
        delay = Math.min(delay * 2, POLL_MAX_MS); // volgende keer opnieuw, iets later
      }
      schedule();
    };
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      delay = POLL_MS;
      void pull();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    void pull();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [doc, pageId]);

  // --- Sjabloonpagina vullen (welkom, werkplek, notulen, …) --------------------------------
  const templateName = template?.name;
  useEffect(() => {
    if (!template || !editable) return;
    const t = setTimeout(async () => {
      // Eerst claimen; alleen wie wint vult de pagina (anders kan het sjabloon er twee keer in komen).
      const won = await claimTemplate(pageId).catch(() => false);
      if (!won) return;
      const first = editor.document[0];
      const isEmpty = editor.document.length <= 1 && (!first || (Array.isArray(first.content) && first.content.length === 0));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (isEmpty) editor.replaceBlocks(editor.document, templateBlocks(template.name, template.refs) as any);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateName, editable, editor, pageId]);

  // --- Menu's -------------------------------------------------------------------------------
  const slashItems = useCallback(
    async (query: string) => {
      const insertAfterCursor = (blocks: unknown[]) => {
        const at = editor.getTextCursorPosition().block;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        editor.insertBlocks(blocks as any, at, "after");
      };
      const dbItem = (template: DbTemplate, aliases: string[]): DefaultReactSuggestionItem => ({
        title: template === "leeg" ? "Database" : `Database: ${DB_TEMPLATE_LABELS[template]}`,
        subtext: template === "leeg" ? "Lege tabel met eigen velden" : "Tabel, bord of kalender, midden op de pagina",
        group: "Databases",
        icon: menuIcon(DB_TEMPLATE_ICONS[template]),
        aliases: ["database", "tabel", "kalender", "bord", ...aliases],
        onItemClick: async () => {
          try {
            const databaseId = await newInlineDatabase(pageId, template);
            insertAfterCursor([{ type: "database", props: { databaseId } }]);
          } catch {
            alertOnce("De database kon niet gemaakt worden. Heb je bewerkrechten op deze pagina?");
          }
        },
      });
      const exitItems: DefaultReactSuggestionItem[] = [
        dbItem("taken", ["taken", "planning", "agenda"]),
        dbItem("todo", ["todo", "to do", "taken"]),
        dbItem("contentkalender", ["content", "social", "posts"]),
        {
          title: "Mijn notities",
          subtext: "Je notities als blok: vastgezet en recent, snel iets toevoegen",
          group: "Databases",
          icon: menuIcon(NotebookPen),
          aliases: ["notities", "notes", "ticktick", "mijn notities"],
          onItemClick: async () => {
            try {
              const { databaseId, viewId } = await newNotesBlock();
              insertAfterCursor([{ type: "database", props: { databaseId, viewId } }]);
            } catch {
              alertOnce("Je notities konden niet ingevoegd worden. Probeer het opnieuw.");
            }
          },
        },
        dbItem("notities", ["notities"]),
        dbItem("leeg", ["leeg"]),
        {
          title: "Grafiek",
          subtext: "Telt rijen van een database per status, keuze of persoon (voor een dashboard)",
          group: "Databases",
          icon: menuIcon(ChartColumn),
          aliases: ["grafiek", "dashboard", "diagram", "chart", "taart", "staaf", "widget"],
          onItemClick: () => insertAfterCursor([{ type: "chart", props: {} }]),
        },
        {
          title: "Logboekdag",
          subtext: "Kopje met de datum van vandaag en een lijstje",
          group: "EXIT",
          icon: menuIcon(NotebookPen),
          aliases: ["logboek", "dag", "vandaag", "datum"],
          onItemClick: () => insertAfterCursor(logbookDay()),
        },
        {
          title: "Datum van vandaag",
          group: "EXIT",
          icon: menuIcon(CalendarDays),
          aliases: ["datum", "vandaag", "today"],
          onItemClick: () =>
            editor.insertInlineContent(new Date().toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" }) + " "),
        },
      ];
      return filterSuggestionItems(
        combineByGroup(getDefaultReactSlashMenuItems(editor), getMultiColumnSlashMenuItems(editor), exitItems),
        query,
      );
    },
    [editor, pageId],
  );

  const mentionItems = useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      const { pages, people } = await findMentionTargets(query, pageId);
      const insert = (kind: "page" | "person", targetId: string, label: string) => () =>
        editor.insertInlineContent([{ type: "mention", props: { kind, targetId, label } }, " "]);
      return [
        ...pages.map((p) => ({
          title: p.title,
          subtext: p.spaceName,
          group: "Pagina's",
          onItemClick: insert("page", p.id, p.title),
        })),
        ...people.map((p) => ({
          title: p.name,
          subtext: "krijgt een melding",
          group: "Collega's die deze pagina kunnen openen",
          onItemClick: insert("person", p.id, p.name),
        })),
      ];
    },
    [editor, pageId],
  );

  const someoneEditing = others.filter((o) => o.editing);

  return (
    <div className={"editor-wrap" + (compact ? " editor-compact" : "")}>
      <div className="editor-status" aria-live="polite">
        {someoneEditing.length > 0 && (
          <span className="presence">
            {someoneEditing.map((o) => o.name).join(", ")} {someoneEditing.length === 1 ? "is" : "zijn"} deze pagina ook aan het bewerken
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
      <BlockNoteView editor={editor} editable={editable} slashMenu={false} formattingToolbar={false} sideMenu={!compact} className="editor">
        <FormattingToolbarController
          formattingToolbar={() => (
            <FormattingToolbar>
              {...getFormattingToolbarItems()}
              <CommentOnSelectionButton key="hb-comment" pageId={pageId} />
            </FormattingToolbar>
          )}
        />
        <SuggestionMenuController triggerCharacter="/" getItems={slashItems} />
        <SuggestionMenuController triggerCharacter="@" getItems={mentionItems} />
      </BlockNoteView>
    </div>
  );
}

let lastAlert = 0;
function alertOnce(message: string) {
  // Eenvoudige melding zonder extra bibliotheek; max. één per 3 seconden.
  if (Date.now() - lastAlert < 3000) return;
  lastAlert = Date.now();
  window.alert(message);
}

/** Knop in de opmaakbalk: reageren op de geselecteerde tekst (zoals in Notion en Google Docs). */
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
