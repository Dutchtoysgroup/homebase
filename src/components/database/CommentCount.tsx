"use client";

import { MessageSquare } from "lucide-react";
import { t } from "@/lib/teksten";
import { ItemLink } from "@/components/ItemPanel";
import { useDbExt } from "./context";

/** Tekstballonnetje met het aantal open gesprekken op een item, zoals in Monday; opent de updates in het zijpaneel. */
export function CommentCount({ rowId }: { rowId: string }) {
  const n = useDbExt().commentCounts?.[rowId];
  if (!n) return null;
  const label = n === 1 ? t("item.gesprek") : t("item.gesprekken", { n });
  return (
    <ItemLink id={rowId} updates className="comment-count" title={label} aria-label={label}>
      <MessageSquare aria-hidden />{n}
    </ItemLink>
  );
}
