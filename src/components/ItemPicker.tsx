"use client";

import { useEffect, useState } from "react";
import { Search, Unlink } from "lucide-react";
import { findItemsForTodo } from "@/app/actions";
import { t } from "@/lib/teksten";

type Found = { id: string; title: string; board: string };

/**
 * To-do's bij een item (1.50): kies het item op een bord waar een eigen to-do bij hoort. Zonder zoekterm de items die
 * aan jou zijn toegewezen; met zoekterm alle items die je mag zien. Staat in een Popover (Mijn werk, Notities & taken).
 */
export function ItemPicker({ current, onPick, onUnlink }: { current?: string | null; onPick: (item: { id: string; title: string; board?: string }) => void; onUnlink?: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      findItemsForTodo(query).then(
        (r) => !stale && setFound(r),
        () => !stale && setFound([]),
      );
    }, query ? 200 : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  const list = found?.filter((f) => f.id !== current) ?? null;
  return (
    <div className="menu item-picker">
      <label className="item-picker-search">
        <Search aria-hidden />
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setFound(null);
          }}
          placeholder={t("bijItem.zoeken")}
          aria-label={t("bijItem.zoekenLabel")}
        />
      </label>
      {!query && list && list.length > 0 && <p className="item-picker-head muted">{t("bijItem.jouwItems")}</p>}
      {list === null ? (
        <p className="item-picker-empty muted">{t("bijItem.laden")}</p>
      ) : list.length === 0 ? (
        <p className="item-picker-empty muted">{t("bijItem.leeg")}</p>
      ) : (
        <ul className="item-picker-list" role="listbox" aria-label={t("bijItem.zoekenLabel")}>
          {list.map((f) => (
            <li key={f.id} role="option" aria-selected={false}>
              <button type="button" className="menu-item" onClick={() => onPick({ id: f.id, title: f.title, board: f.board })}>
                <span className="item-picker-title">{f.title}</span>
                <span className="muted item-picker-board">{f.board}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && onUnlink && (
        <button type="button" className="menu-item item-picker-unlink" onClick={onUnlink}>
          <Unlink aria-hidden /> {t("bijItem.los")}
        </button>
      )}
      <p className="item-picker-note muted">{t("bijItem.privé")}</p>
    </div>
  );
}
