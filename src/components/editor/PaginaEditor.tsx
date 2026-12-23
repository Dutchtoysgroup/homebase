"use client";

import { useCallback, useState, type ComponentProps } from "react";
import { EditorLoader } from "./EditorLoader";
import { useHoogte } from "./useHoogte";

/**
 * De editor op de pagina zelf (PB-1). Zolang hij laadt, staat er een vak met de hoogte van de vorige keer. Wat onder de
 * tekst hoort (`.na-editor` in p/[id]/page.tsx), wordt pas zichtbaar als `data-klaar` hier staat; dat regelt globals.css,
 * zodat het er voor een schermlezer en zonder JavaScript gewoon is.
 */
export function PaginaEditor(props: ComponentProps<typeof EditorLoader>) {
  const [klaar, setKlaar] = useState(false);
  const { kader, inhoud } = useHoogte(props.pageId, klaar);
  const onReady = useCallback(() => void requestAnimationFrame(() => setKlaar(true)), []);
  return (
    <div ref={kader} className="editor-plek" data-klaar={klaar || undefined}>
      <div ref={inhoud}>
        <EditorLoader {...props} onReady={onReady} />
      </div>
    </div>
  );
}
