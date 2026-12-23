"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, Kanban, ListChecks, Smartphone, X } from "lucide-react";
import { rondleidingStapAction, rondleidingWegAction } from "@/app/actions";
import { desktop } from "@/lib/desktop-client";
import type { Rondleiding as Data, RondleidingStap } from "@/lib/nieuw-account";
import { recentBoards } from "@/lib/recent-boards";
import { t } from "@/lib/teksten";
import { TeamKiezer, type TeamKeuze } from "./TeamKiezer";
import { offerUndo } from "./UndoLayer";
import { showToast } from "./Toast";

/**
 * De lege Mijn werk is de rondleiding (NC-8, NC-10): drie dingen om te doen, die zichzelf afvinken. Alleen voor een
 * nieuw account (zie src/lib/nieuw-account.ts), te verbergen, en weg zodra alle drie gedaan zijn. `children` is de
 * gewone lege staat: die staat er als er geen rondleiding is.
 */
export function Rondleiding({ data, keuze, eigenTodo, children }: { data: Data | null; keuze: TeamKeuze | null; eigenTodo: boolean; children: ReactNode }) {
  const [klaar, setKlaar] = useState<RondleidingStap[]>(data?.klaar ?? []);
  const [weg, setWeg] = useState(false);
  const gemeld = useRef(new Set<RondleidingStap>());
  const isKlaar = (s: RondleidingStap) => klaar.includes(s) || (s === "todo" && eigenTodo);

  useEffect(() => {
    if (!data) return;
    const meld = (s: RondleidingStap) => {
      if (data.klaar.includes(s) || gemeld.current.has(s)) return;
      gemeld.current.add(s);
      setKlaar((k) => (k.includes(s) ? k : [...k, s]));
      // Mislukt het, dan ziet het scherm het de volgende keer vanzelf weer.
      void rondleidingStapAction(s).catch(() => gemeld.current.delete(s));
    };
    if (eigenTodo) meld("todo");
    if (recentBoards().length) meld("bord");
    const alsApp = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (alsApp && !desktop()) meld("telefoon");
  }, [data, eigenTodo]);

  // Een nieuwe collega kan meteen typen. Niet op een touchscherm: daar zou het toetsenbord de helft bedekken.
  const magTypen = useRef(Boolean(data && !data.klaar.includes("todo") && !eigenTodo));
  useEffect(() => {
    if (!magTypen.current || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    if (new URLSearchParams(window.location.search).has("item")) return;
    document.querySelector<HTMLInputElement>(".my-work .mw-add input")?.focus({ preventScroll: true });
  }, []);

  if (!data || weg) return children;

  const zetWeg = async (naar: boolean) => {
    setWeg(naar);
    await rondleidingWegAction(naar);
  };
  const typen = () => {
    const veld = document.querySelector<HTMLInputElement>(".my-work .mw-add input");
    veld?.focus();
    veld?.scrollIntoView({ block: "nearest" });
  };

  const stappen: { id: RondleidingStap; icon: typeof ListChecks; titel: string; uitleg: ReactNode; knop?: ReactNode }[] = [
    { id: "todo", icon: ListChecks, titel: t("rondleiding.todo"), uitleg: t("rondleiding.todoUitleg"), knop: <button type="button" className="btn small" onClick={typen}>{t("rondleiding.todoKnop")}</button> },
    {
      id: "bord",
      icon: Kanban,
      titel: t("rondleiding.bord"),
      uitleg: data.team ? t("rondleiding.bordUitleg", { team: data.team.naam }) : keuze ? <>{t("rondleiding.bordGeenTeam")}<TeamKiezer keuze={keuze} kop={false} /></> : null,
      knop: data.team ? <Link href={data.team.href} className="btn small">{t("rondleiding.bordKnop")}</Link> : undefined,
    },
    { id: "telefoon", icon: Smartphone, titel: t("rondleiding.telefoon"), uitleg: t("rondleiding.telefoonUitleg"), knop: <Link href="/gids#telefoon" className="btn small">{t("rondleiding.telefoonKnop")}</Link> },
  ];
  const alles = stappen.every((s) => isKlaar(s.id));

  return (
    <section className="rondleiding" aria-labelledby="rondleiding-titel">
      <header className="widget-head">
        <h2 id="rondleiding-titel">{t("rondleiding.titel")}</h2>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            void zetWeg(true).then(
              () =>
                offerUndo(t("rondleiding.verborgen"), {
                  label: t("rondleiding.verborgen"),
                  run: async () => {
                    await zetWeg(false);
                    return { restored: 1, skipped: 0 };
                  },
                }),
              () => {
                setWeg(false);
                showToast(t("startpakket.mislukt"), { error: true });
              },
            );
          }}
        >
          <X aria-hidden /> {t("rondleiding.weg")}
        </button>
      </header>
      <ol>
        {stappen.map((s) => {
          const af = isKlaar(s.id);
          const Icon = af ? CircleCheck : s.icon;
          return (
            <li key={s.id} className={af ? "klaar" : undefined}>
              <Icon aria-hidden />
              <div>
                <strong>{s.titel}</strong>
                {af ? <span className="sr-only"> ({t("rondleiding.klaar")})</span> : <div className="muted">{s.uitleg}</div>}
              </div>
              {!af && s.knop}
            </li>
          );
        })}
      </ol>
      <p className="muted rondleiding-ook">
        {t("rondleiding.ook")} <Link href="/vastleggen">{t("rondleiding.ookSnel")}</Link> {t("rondleiding.ookSnelUitleg")}
        <span className="web-only"> · <Link href="/download">{t("rondleiding.ookApp")}</Link></span>
      </p>
      {alles && <p className="muted">{t("rondleiding.allesKlaar")}</p>}
    </section>
  );
}
