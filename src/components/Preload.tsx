"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useState, useTransition, type ComponentProps, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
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
  return pending ? <Progress /> : null;
}

function Progress() {
  return createPortal(
    <div role="status" className="nav-progress"><span className="sr-only">{t("navigatie.laden")}</span></div>,
    document.body,
  );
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

type Handlers = Pick<ComponentProps<"a">, "onClick" | "onMouseEnter" | "onTouchStart" | "onFocus">;
const PageHandlers = createContext<Handlers>({});

/** Duizend links in een kalender hoeven niet elk de router te volgen. Deel de navigatie,
 * het voorbereiden bij aanwijzen en de voortgangsbalk binnen één weergave. */
export function RowLinks({ className, children }: { className: string; children: ReactNode }) {
  const router = useRouter();
  const [pending, navigate] = useTransition();
  const handlers = useMemo(() => {
    const prepare = (e: SyntheticEvent<HTMLAnchorElement>) => {
      if (!canPreload()) return;
      prepareEditor();
      router.prefetch(e.currentTarget.pathname);
    };
    const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.currentTarget.target) return;
      e.preventDefault();
      const path = e.currentTarget.pathname;
      navigate(() => router.push(path));
    };
    return { onMouseEnter: prepare, onFocus: prepare, onTouchStart: prepare, onClick };
  }, [router, navigate]);
  return (
    <PageHandlers.Provider value={handlers}>
      <div className={className}>{children}</div>
      {pending && <Progress />}
    </PageHandlers.Provider>
  );
}

export function RowLink({ id, ...props }: Omit<ComponentProps<"a">, "href"> & { id: string }) {
  return <a {...props} href={`/p/${id}`} {...useContext(PageHandlers)} />;
}
