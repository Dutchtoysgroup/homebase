"use client";

import dynamic from "next/dynamic";
import type { PageEditorProps } from "./PageEditor";
import { EditorSkeleton } from "@/components/Skeletons";

/** Laadt de editor pas in de browser, zodat de pagina zelf snel verschijnt (R86). */
const PageEditor = dynamic(() => import("./PageEditor"), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

export function EditorLoader(props: PageEditorProps) {
  return <PageEditor {...props} />;
}
