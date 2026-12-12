"use client";

import { useEffect, useState } from "react";
import type { PageEditorProps } from "./PageEditor";
import { EditorSkeleton } from "@/components/Skeletons";

type Loaded = { Editor: typeof import("./PageEditor").default } | { error: unknown };

/** Alleen in de browser laden. Gebruik ook bij een al voorbereide editor dezelfde import.
 * Na wisselen van notitie hoeft React zo geen tweede laadbeeld vast te houden. */
export function EditorLoader(props: PageEditorProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let active = true;
    import("./PageEditor").then(
      ({ default: Editor }) => { if (active) setLoaded({ Editor }); },
      (error) => { if (active) setLoaded({ error }); },
    );
    return () => { active = false; };
  }, []);
  if (!loaded) return <EditorSkeleton />;
  if ("error" in loaded) throw loaded.error;
  return <loaded.Editor {...props} />;
}
