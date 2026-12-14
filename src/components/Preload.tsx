"use client";

import Link, { useLinkStatus } from "next/link";
import { useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/teksten";

let editorRequested = false;
let boardRequested = false;

function canPreload() {
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !conn?.saveData && !conn?.effectiveType?.includes("2g");
}

export function prepareEditor() {
  if (editorRequested || !canPreload()) return;
  editorRequested = true;
  void import("./editor/PageEditor").catch(() => { editorRequested = false; });
}

// De vorige pagina blijft bruikbaar tot de nieuwe klaar is. Ook zichtbaar vanuit een smalle zijbalk.
function NavigationProgress() {
  const { pending } = useLinkStatus();
  return pending ? createPortal(
    <div role="status" className="nav-progress"><span className="sr-only">{t("navigatie.laden")}</span></div>,
    document.body,
  ) : null;
}

/** Bij lange lijsten alleen de bestemming voorbereiden die iemand aanwijst of met het toetsenbord bereikt. */
export function WorkspaceLink({ editor, board, children, ...props }: ComponentProps<typeof Link> & { editor?: boolean; board?: boolean }) {
  const [active, setActive] = useState(false);
  const prepare = () => {
    if (!canPreload()) return;
    setActive(true);
    if (editor) prepareEditor();
    if (board && !boardRequested) {
      boardRequested = true;
      void import("./board/BoardView").catch(() => { boardRequested = false; });
    }
  };
  return (
    <Link {...props} prefetch={active ? null : false} onMouseEnter={prepare} onFocus={prepare} onTouchStart={prepare}>
      {children}<NavigationProgress />
    </Link>
  );
}
