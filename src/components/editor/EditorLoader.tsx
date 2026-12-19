"use client";

import { loadInBrowser } from "./loadInBrowser";
import { EditorSkeleton } from "@/components/Skeletons";

export const EditorLoader = loadInBrowser(() => import("./PageEditor").then(m => m.default), <EditorSkeleton />);
