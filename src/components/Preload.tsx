"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

let editorRequested = false;

export function prepareEditor() {
  if (editorRequested) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || conn?.effectiveType?.includes("2g")) return;
  editorRequested = true;
  void import("./editor/PageEditor").catch(() => { editorRequested = false; });
}

/** Bij lange lijsten alleen de bestemming voorbereiden die iemand aanwijst of met het toetsenbord bereikt. */
export function WorkspaceLink({ editor, ...props }: ComponentProps<typeof Link> & { editor?: boolean }) {
  const [active, setActive] = useState(false);
  const prepare = () => {
    setActive(true);
    if (editor) prepareEditor();
  };
  return <Link {...props} prefetch={active ? null : false} onMouseEnter={prepare} onFocus={prepare} onTouchStart={prepare} />;
}
