"use client";

import { useEffect, useState } from "react";
import { Share2, UsersRound } from "lucide-react";
import { deelLijstAction, lijstDelingAction, pageSharingAction, shareTeamAction, sharePageAction, stopLijstDelenAction, unshareTeamAction, unsharePageAction } from "@/app/actions";
import type { PageSharing } from "@/lib/access";
import { LEVEL_LABELS } from "@/lib/permissions";
import { LIJST_LEVELS } from "@/lib/lijst-delen-model";
import { Popover } from "@/components/database/Popover";
import { AvatarFace } from "@/components/Avatar";
import { showToast } from "@/components/Toast";
import { t, type TekstKey } from "@/lib/teksten";

const GRANT_LEVELS = ["read", "comment", "edit", "full"] as const;
type GrantLevel = (typeof GRANT_LEVELS)[number];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
/** Met hoeveel collega's en teams, los en via de lijst waar een notitie in staat (wie allebei is, telt één keer). */
export const shareCount = (s: Pick<PageSharing, "grants" | "teamGrants" | "viaLijst">) =>
  s.grants.length + s.teamGrants.length
  + (s.viaLijst?.people ?? []).filter((p) => (p.id ? !s.grants.some((g) => g.userId === p.id) : !s.teamGrants.some((g) => `Team ${g.name}` === p.name))).length;

type Stand = Awaited<ReturnType<typeof pageSharingAction>>;
interface DeelDoel {
  stand: () => Promise<Stand>;
  persoon: (userId: string, level: GrantLevel) => Promise<Stand>;
  team: (spaceId: string, level: GrantLevel) => Promise<Stand>;
  stopPersoon: (userId: string) => Promise<Stand>;
  stopTeam: (spaceId: string) => Promise<Stand>;
}
/** Wat je deelt: een pagina, bord of notitie, of een hele lijst uit je Notities. */
const vanPagina = (id: string): DeelDoel => ({
  stand: () => pageSharingAction(id),
  persoon: (userId: string, level: GrantLevel) => sharePageAction(id, userId, level),
  team: (spaceId: string, level: GrantLevel) => shareTeamAction(id, spaceId, level),
  stopPersoon: (userId: string) => unsharePageAction(id, userId),
  stopTeam: (spaceId: string) => unshareTeamAction(id, spaceId),
});
const vanLijst = (id: string): DeelDoel => ({
  stand: () => lijstDelingAction(id),
  persoon: (userId, level) => deelLijstAction(id, { userId }, level),
  team: (spaceId, level) => deelLijstAction(id, { spaceId }, level),
  stopPersoon: (userId) => stopLijstDelenAction(id, { userId }),
  stopTeam: (spaceId) => stopLijstDelenAction(id, { spaceId }),
});

/** Haal de keuzelijst met collega's en teams alleen op als de gebruiker het paneel opent. */
export function PageSharePanel({ pageId, count }: { pageId: string; count: number }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="panel" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><Share2 aria-hidden /> {t("delen.knop")} {count > 0 && <span className="tag neutral">{count}</span>}</summary>
      <div>
        {open && <SharePanel pageId={pageId} empty={t("delen.uitlegPagina")} />}
      </div>
    </details>
  );
}

/**
 * Knop Delen voor een pagina buiten de pagina zelf, zoals een notitie op Notities & taken. Haalt bij openen de stand
 * op en werkt met dezelfde rechten als het deelpaneel onder een pagina (alleen wie mag delen, ziet de inhoud).
 */
export function ShareMenu({
  pageId,
  initialCount = 0,
  onChange,
  className = "btn ghost small tt-reminder-btn",
  notitie = false,
}: {
  pageId: string;
  /** Met hoeveel collega's en teams al gedeeld (zolang het menu nog niet open is geweest). */
  initialCount?: number;
  /** Na delen of stoppen, bijvoorbeeld om de lijst Gedeeld bij te werken. */
  onChange?: () => void;
  className?: string;
  /** Een notitie of to-do: vertel waar je collega hem ziet, en wat delen betekent. */
  notitie?: boolean;
}) {
  const [count, setCount] = useState<number>(initialCount);
  useEffect(() => setCount(initialCount), [initialCount]);
  return (
    <Popover
      label={count ? t("delen.aantal", { aantal: count }) : t("delen.titel")}
      triggerClassName={className + (count ? " set" : "")}
      width={360}
      commando="pagina.delen"
      trigger={
        <>
          <Share2 aria-hidden /> <span className="tt-reminder-label">{count ? count : t("delen.knop")}</span>
        </>
      }
    >
      <SharePanel key={pageId} pageId={pageId} onCount={setCount} onChange={onChange} intro={t("delen.uitleg")} notitie={notitie} />
    </Popover>
  );
}

/**
 * Delen met een collega of een team (V2), voor pagina's, borden en notities. Eén keuzelijst: kies je een naam of
 * team, dan is het meteen gedeeld met "Kan bewerken" (twee klikken vanaf de knop Delen). Het niveau pas je daarna per
 * regel aan. Een team is een gedeelde ruimte; wie er later lid van wordt, kan er vanzelf bij.
 */
export function SharePanel({
  pageId,
  onCount,
  onChange,
  intro,
  empty = t("delen.niemand"),
  notitie = false,
  lijst,
}: {
  /** De pagina, of bij `lijst` het id van de lijst. */
  pageId: string;
  onCount?: (n: number) => void;
  onChange?: () => void;
  /** Uitleg bovenaan (bijvoorbeeld bij een privénotitie). */
  intro?: string;
  /** Tekst als er nog met niemand gedeeld is. */
  empty?: string;
  notitie?: boolean;
  /** Een hele lijst uit je Notities (src/lib/lijst-delen.ts): de naam. Zonder volledige toegang, en met eigen teksten. */
  lijst?: string;
}) {
  const doel = lijst === undefined ? vanPagina(pageId) : vanLijst(pageId);
  const levels = lijst === undefined ? GRANT_LEVELS : LIJST_LEVELS;
  const [sharing, setSharing] = useState<PageSharing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  const apply = (r: Stand) => {
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setError(null);
    setSharing(r.sharing);
    onCount?.(shareCount(r.sharing));
    return true;
  };

  useEffect(() => {
    let live = true;
    void doel.stand().then(
      (r) => live && apply(r),
      () => { if (live) setError(t("delen.ladenFout")); },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, retry]);

  const run = async (action: () => Promise<Stand>, message: string | ((plek: string) => string), success = true) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await action();
      if (apply(r)) {
        showToast(typeof message === "string" ? message : message(r.ok && "plek" in r && typeof r.plek === "string" ? r.plek : t("teller.gedeeldMetMij")), success ? { success: true } : undefined);
        onChange?.();
      }
    } catch {
      setError(t("delen.bewarenFout"));
    } finally {
      setBusy(false);
    }
  };

  const pick = (value: string) => {
    if (!sharing || !value) return;
    const [kind, id] = value.split(":") as ["team" | "user", string];
    if (kind === "team") {
      const name = sharing.teams.find((x) => x.id === id)?.name ?? "";
      void run(() => doel.team(id, "edit"), lijst !== undefined ? t("lijstDelen.teamZiet", { naam: name, lijst }) : notitie ? (plek) => t("delen2.teamZiet", { naam: name, plek }) : t("delen.gedeeldTeam", { naam: name }));
    } else {
      const name = sharing.colleagues.find((x) => x.id === id)?.name ?? "";
      void run(() => doel.persoon(id, "edit"), lijst !== undefined ? t("lijstDelen.ziet", { naam: name.split(/\s+/)[0]!, lijst }) : notitie ? (plek) => t("delen2.ziet", { naam: name.split(/\s+/)[0]!, plek }) : t("delen.gedeeld", { naam: name }));
    }
  };

  if (error && !sharing) return (
    <div>
      <p className="pop-note share-error" role="alert">{error}</p>
      <button type="button" className="btn small" onClick={() => { setError(null); setRetry((n) => n + 1); }}>{t("verbinding.opnieuw")}</button>
    </div>
  );
  if (!sharing) return <p className="muted pop-note">{t("delen.laden")}</p>;
  const nothing = !sharing.grants.length && !sharing.teamGrants.length;
  const choices = sharing.teams.length + sharing.colleagues.length;
  const kies = lijst === undefined ? "delen.kies" : "lijstDelen.kies";
  const gegeven = [...sharing.grants, ...sharing.teamGrants].map((g) => g.level);
  return (
    <div className="pop-form mb-share">
      {intro && <p className="muted pop-note">{intro}</p>}
      {error && <p className="pop-note share-error">{error}</p>}
      {choices > 0 ? (
        <select
          className="mb-share-pick"
          aria-label={t(kies)}
          value=""
          disabled={busy}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">{t(kies)}</option>
          {sharing.teams.length > 0 && (
            <optgroup label={t("delen.teams")}>
              {sharing.teams.map((x) => <option key={x.id} value={`team:${x.id}`}>{x.icon ? `${x.icon} ` : ""}{x.name}</option>)}
            </optgroup>
          )}
          {sharing.colleagues.length > 0 && (
            <optgroup label={t("delen.collegas")}>
              {sharing.colleagues.map((c) => <option key={c.id} value={`user:${c.id}`}>{c.name}</option>)}
            </optgroup>
          )}
        </select>
      ) : (
        <p className="muted pop-note">{t("delen.alleCollegas")}</p>
      )}
      {sharing.viaLijst && <p className="pop-note share-via"><Share2 className="inline-icon" aria-hidden /> {t("lijstDelen.viaLijst", { lijst: sharing.viaLijst.name, namen: sharing.viaLijst.people.map((p) => p.name).join(", ") })}</p>}
      {nothing ? !sharing.viaLijst && <p className="muted pop-note">{empty}</p> : !notitie && lijst === undefined && <p className="muted pop-note small">{t("delen.snel")}</p>}
      {notitie && <p className="muted pop-note small">{t(betekenis(gegeven))} {t("delen2.toewijzen")}</p>}
      {lijst !== undefined && <p className="muted pop-note small">{t(betekenisLijst(gegeven))}</p>}
      {sharing.teamGrants.map((g) => (
        <ShareRow
          key={g.spaceId}
          avatar={<span className="mb-avatar small team" aria-hidden>{g.icon || <UsersRound />}</span>}
          name={g.name}
          sub={t("delen.teamLabel")}
          level={g.level}
          levels={levels}
          busy={busy}
          onLevel={(l) => void run(() => doel.team(g.spaceId, l), t("delen.niveauGewijzigd", { naam: g.name, niveau: LEVEL_LABELS[l] }))}
          onStop={() => void run(() => doel.stopTeam(g.spaceId), t("delen.gestopt", { naam: g.name }), false)}
        />
      ))}
      {sharing.grants.map((g) => (
        <ShareRow
          key={g.userId}
          avatar={<span className="mb-avatar small" aria-hidden><AvatarFace userId={g.userId}>{initials(g.name)}</AvatarFace></span>}
          name={g.name}
          level={g.level}
          levels={levels}
          busy={busy}
          onLevel={(l) => void run(() => doel.persoon(g.userId, l), t("delen.niveauGewijzigd", { naam: g.name, niveau: LEVEL_LABELS[l] }))}
          onStop={() => void run(() => doel.stopPersoon(g.userId), t("delen.gestopt", { naam: g.name }), false)}
        />
      ))}
    </div>
  );
}

/** Wat delen hier betekent: het niveau dat iedereen heeft. Nog met niemand gedeeld: het niveau dat je collega krijgt. */
function betekenis(levels: GrantLevel[]): TekstKey {
  const [eerste = "edit", ...rest] = levels;
  if (rest.some((l) => l !== eerste)) return "delen2.verschilt";
  return ({ read: "delen2.lezen", comment: "delen2.reageren", edit: "delen2.schrijven", full: "delen2.volledig" } as const)[eerste];
}

/** Hetzelfde voor een hele lijst: daar mag je bij bewerken ook zelf notities toevoegen. */
function betekenisLijst(levels: GrantLevel[]): TekstKey {
  const k = betekenis(levels);
  return k === "delen2.lezen" ? "lijstDelen.lezen" : k === "delen2.reageren" ? "lijstDelen.reageren" : k === "delen2.schrijven" ? "lijstDelen.schrijven" : k;
}

function ShareRow({ avatar, name, sub, level, levels, busy, onLevel, onStop }: {
  avatar: React.ReactNode;
  name: string;
  sub?: string;
  level: GrantLevel;
  levels: readonly GrantLevel[];
  busy: boolean;
  onLevel: (l: GrantLevel) => void;
  onStop: () => void;
}) {
  return (
    <div className="mb-share-row">
      {avatar}
      <span className="mb-share-name">{name}{sub && <span className="muted"> · {sub}</span>}</span>
      <select aria-label={t("delen.niveau", { naam: name })} value={level} disabled={busy} onChange={(e) => onLevel(e.target.value as GrantLevel)}>
        {levels.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
      </select>
      <button type="button" className="btn ghost small" disabled={busy} onClick={onStop}>{t("delen.stop")}</button>
    </div>
  );
}
