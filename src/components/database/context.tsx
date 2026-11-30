"use client";

import { createContext, useContext } from "react";
import type { RelatedDb } from "@/lib/db-compute";
import type { Color, Row } from "@/lib/db-model";

/** Wat cellen en weergaven extra nodig hebben: gekoppelde databases, formulefouten, kleurregels, schemarecht. */
export interface DbExt {
  databaseId: string;
  related: Record<string, RelatedDb>;
  errors: Record<string, string>;
  colorOf: (row: Row) => Color | null;
  /** Velden en weergaven aanpassen (bewerkrecht, en bij vergrendeling volledige toegang). */
  schemaEditable: boolean;
  /** Open gesprekken (reacties/updates) per rij. */
  commentCounts?: Record<string, number>;
  /** Tijdregistratie per rij. */
  time?: Record<string, import("@/lib/time-tracking").TimeTotals>;
  /** Na starten/stoppen van een timer opnieuw laden. */
  reload?: () => void;
}

const Ctx = createContext<DbExt>({ databaseId: "", related: {}, errors: {}, colorOf: () => null, schemaEditable: false });
export const DbExtProvider = Ctx.Provider;
export const useDbExt = () => useContext(Ctx);
