/**
 * Het editorschema: welke blokken en inline-elementen er bestaan. Bewust géén "use client": de server gebruikt dit
 * schema ook, om geïmporteerde Notion-pagina's om te zetten naar een Yjs-document (src/lib/notion-import.ts).
 * Hoe de eigen blokken eruitzien, regelt de browser via `renderers` (gezet in PageEditor).
 */
import type { ReactNode } from "react";
import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from "@blocknote/core";
import { createReactBlockSpec, createReactInlineContentSpec } from "@blocknote/react";
import { withMultiColumn } from "@blocknote/xl-multi-column";

export interface MentionProps {
  kind: "page" | "person" | "task";
  targetId: string;
  label: string;
}

export interface ChartProps {
  databaseId: string;
  title: string;
  kind: string;
  groupBy: string;
  metric: string;
  onlyOpen: boolean;
}

/** Kalender over borden (plan 4.8); `sources` is JSON (zie src/lib/calendar-block.ts). */
export interface CalendarProps {
  title: string;
  sources: string;
  colorBy: string;
  label: string;
  range: string;
  weekends: boolean;
  /** Tijden tonen bij items met een tijd (standaard aan). */
  times: boolean;
  /** Itemnamen verbergen: alleen een gekleurd blokje (met de naam als tip), of het label. */
  hideNames: boolean;
  /** Alleen de laagste subitems: een item met subitems toont alleen zijn subitems. */
  lowest: boolean;
}

export const renderers: {
  mention: (props: MentionProps) => ReactNode;
  database: (props: { databaseId: string; viewId: string }) => ReactNode;
  chart: (props: { props: ChartProps; update: (patch: Partial<ChartProps>) => void; editable: boolean }) => ReactNode;
  calendar: (props: { props: CalendarProps; update: (patch: Partial<CalendarProps>) => void; editable: boolean }) => ReactNode;
} = {
  // Op de server (export, Markdown) is er geen browser-weergave; dan een korte tekst in plaats van niets, want
  // BlockNote verwacht bij elk blok een element.
  mention: ({ label }) => label,
  database: () => <p>[Database]</p>,
  chart: ({ props }) => <p>[Grafiek{props.title ? `: ${props.title}` : ""}]</p>,
  calendar: ({ props }) => <p>[Kalender{props.title ? `: ${props.title}` : ""}]</p>,
};

const Mention = createReactInlineContentSpec(
  {
    type: "mention",
    propSchema: {
      kind: { default: "page" as "page" | "person" | "task" },
      targetId: { default: "" },
      label: { default: "" },
    },
    content: "none",
  },
  {
    render: ({ inlineContent }) => <>{renderers.mention(inlineContent.props as MentionProps)}</>,
  },
);

/** Een database midden op een pagina (R12). */
const DatabaseBlock = createReactBlockSpec(
  {
    type: "database",
    propSchema: {
      databaseId: { default: "" },
      viewId: { default: "" },
    },
    content: "none",
  },
  {
    /**
     * Niet selecteerbaar: klikken, toetsen en plakken in de tabel zijn voor de tabel (R20), niet voor de editor. Zo
     * haalt Delete in een cel ook niet het hele blok weg. Verwijderen of verslepen kan via het blokmenu links.
     */
    meta: { selectable: false },
    render: ({ block }) => <>{renderers.database({ databaseId: block.props.databaseId, viewId: block.props.viewId })}</>,
  },
)();

/** Grafiek van een database (dashboards): telt of telt op per keuze, status of persoon. */
const ChartBlock = createReactBlockSpec(
  {
    type: "chart",
    propSchema: {
      databaseId: { default: "" },
      title: { default: "" },
      kind: { default: "bar" },
      groupBy: { default: "" },
      metric: { default: "count" },
      onlyOpen: { default: false },
    },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <>
        {renderers.chart({
          props: block.props as ChartProps,
          editable: editor.isEditable,
          update: (patch) => editor.updateBlock(block, { props: patch as never }),
        })}
      </>
    ),
  },
)();

/** Kalender over borden (plan 4.8): de items van een of meer borden in één maand- of weekkalender. */
const CalendarBlock = createReactBlockSpec(
  {
    type: "calendar",
    propSchema: {
      title: { default: "" },
      sources: { default: "[]" },
      colorBy: { default: "board" },
      label: { default: "none" },
      range: { default: "month" },
      weekends: { default: true },
      times: { default: true },
      hideNames: { default: false },
      lowest: { default: false },
    },
    content: "none",
  },
  {
    // Zoals het bord: klikken en slepen in de kalender zijn voor de kalender, niet voor de editor.
    meta: { selectable: false },
    render: ({ block, editor }) => (
      <>
        {renderers.calendar({
          props: block.props as CalendarProps,
          editable: editor.isEditable,
          update: (patch) => editor.updateBlock(block, { props: patch as never }),
        })}
      </>
    ),
  },
)();

export const editorSchema = withMultiColumn(
  BlockNoteSchema.create({
    blockSpecs: { ...defaultBlockSpecs, database: DatabaseBlock, chart: ChartBlock, calendar: CalendarBlock },
    inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention },
  }),
);
