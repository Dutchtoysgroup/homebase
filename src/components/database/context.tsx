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
}

const Ctx = createContext<DbExt>({ databaseId: "", related: {}, errors: {}, colorOf: () => null, schemaEditable: false });
export const DbExtProvider = Ctx.Provider;
export const useDbExt = () => useContext(Ctx);
