"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, ListTodo, Pause, Play, Plus, Search, Settings2, SkipForward, Square, Timer as TimerIcon, Trash2, X } from "lucide-react";
import {
  addFocusRecordAction,
  deleteFocusRecordAction,
  focusRecordsAction,
  focusTasksAction,
  getFocusAction,
  pauseFocusAction,
  resumeFocusAction,
  saveFocusSettingsAction,
  setFocusTaskAction,
  skipBreakAction,
  startFocusAction,
  stopFocusAction,
} from "@/app/focus-actions";
import type { FocusRecord, FocusSnapshot } from "@/lib/focus";
import {
  AMBIENTS,
  elapsedMs,
  FOCUS_PRESETS,
  formatClock,
  formatFocusTime,
  isRunning,
  LIMITS,
  manualPomos,
  PHASE_LABELS,
  presetOf,
  remainingMs,
  type Ambient,
  type FocusSettings,
} from "@/lib/focus-model";
import { dayKey } from "@/lib/db-model";
import { dayLabel } from "@/lib/notes-model";
import { t } from "@/lib/teksten";
import { playSound, setAmbient, unlockAudio } from "@/lib/sounds";
import { showToast } from "@/components/Toast";
import { Popover } from "@/components/database/Popover";
import { haalWeg } from "@/components/weghalen";
import { amsterdam, vandaag } from "@/lib/datum";
import { runFocus, setFocusSnapshot, useFocusState, useTick } from "./focus-store";
import { desktop } from "@/lib/desktop-client";
import { FocusCharts } from "./FocusCharts";
import { DateInput, TimeInput } from "@/components/DateInput";

/**
 * De pagina Focus, zoals de pomodoro in TickTick: links de timer (25 of 50 minuten in één klik, of de stopwatch),
 * rechts het overzicht (pomo's en focustijd vandaag en totaal) en de focusrecords per dag.
 */

type Task = { id: string; title: string; list: string | null; deadline: string | null };

const isTyping = (el: EventTarget | null) => Boolean((el as HTMLElement | null)?.closest?.("input, textarea, select, button, [contenteditable='true'], [role='dialog']"));

/** Toestemming voor systeemmeldingen vragen (alleen na een klik, zoals browsers willen). */
function askNotifications(settings: FocusSettings) {
  try {
    if (settings.notify && "Notification" in window && Notification.permission === "default") void Notification.requestPermission();
  } catch {
    /* geen meldingen */
  }
}

export function FocusApp({ initial, initialRecords }: { initial: FocusSnapshot; initialRecords: { records: FocusRecord[]; more: boolean } }) {
  const { focus: live } = useFocusState();
  useEffect(() => setFocusSnapshot(initial), [initial]);
  const focus = live ?? initial;
  const { settings, timer, stats, task } = focus;
  const running = Boolean(timer && isRunning(timer));
  const paused = Boolean(timer?.pausedAt);
  const now = useTick(running && !paused);
  const [mode, setMode] = useState<"pomo" | "stopwatch">(timer?.mode ?? "pomo");
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  useEffect(() => {
    if (timer && running) setMode(timer.mode);
  }, [timer, running]);

  // --- Records: opnieuw ophalen als de cijfers veranderen (focus klaar, gestopt) ---------------------------
  const [records, setRecords] = useState(initialRecords);
  const statKey = `${stats.totalPomos}:${stats.totalSeconds}`;
  const firstStat = useRef(statKey);
  useEffect(() => {
    if (firstStat.current === statKey) return;
    firstStat.current = statKey;
    void focusRecordsAction().then(setRecords, () => {});
  }, [statKey]);

  const act = async <T extends object>(p: () => Promise<import("@/app/focus-actions").FocusResult<T>>) => {
    if (busy) return null;
    setBusy(true);
    try {
      return await runFocus(p());
    } finally {
      setBusy(false);
    }
  };

  // --- Wat de timer nu laat zien -----------------------------------------------------------------------
  const phase = timer?.phase ?? "focus";
  const isStopwatch = running ? timer!.mode === "stopwatch" : mode === "stopwatch";
  const total = isStopwatch ? null : (timer?.minutes ?? settings.focusMinutes) * 60_000;
  const shownMs = !timer || !running ? (isStopwatch ? 0 : total!) : timer.minutes === null ? elapsedMs(timer, now) : (remainingMs(timer, now) ?? 0);
  const progress = total && timer && running ? Math.min(1, elapsedMs(timer, now) / total) : 0;
  const waitingBreak = Boolean(timer && !running && timer.phase !== "focus");
  const preset = presetOf(settings);

  const start = async () => {
    askNotifications(settings);
    // Geluid mag pas na een klik; zo staat het klaar voor het einde van de focus.
    unlockAudio();
    await act(() => startFocusAction({ mode: isStopwatch ? "stopwatch" : "pomo" }));
  };
  const stop = async () => {
    const r = await act(() => stopFocusAction());
    if (!r) return;
    if (phase !== "focus") return;
    if (r.saved) showToast(`Gestopt. ${formatFocusTime(r.saved.seconds)} focustijd bewaard${isStopwatch ? "" : " (geen pomo: de focus was nog niet af)"}.`);
    else showToast("Gestopt. Korter dan 5 minuten, dus niet bewaard.");
  };
  const pickPreset = (key: string) => {
    const p = FOCUS_PRESETS.find((x) => x.key === key);
    if (p) void act(() => saveFocusSettingsAction({ focusMinutes: p.focusMinutes, shortBreakMinutes: p.shortBreakMinutes }));
  };

  // Spatie: starten, pauzeren en doorgaan.
  const keyRef = useRef<() => void>(() => {});
  keyRef.current = () => {
    if (!running) void start();
    else if (paused) void act(() => resumeFocusAction());
    else if (phase === "focus") void act(() => pauseFocusAction());
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || document.querySelector(".popover")) return;
      e.preventDefault();
      keyRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const goal = stats.goal;
  const R = 112;
  const C = 2 * Math.PI * R;
  const label = waitingBreak ? `${PHASE_LABELS[phase]} staat klaar` : isStopwatch ? "Stopwatch" : PHASE_LABELS[phase];

  return (
    <article className="page page-plain page-wide focus-page">
      <header className="page-head">
        <h1>Focus</h1>
        <p className="muted">Werk in blokken van 25 of 50 minuten met een korte pauze ertussen. Alleen jij ziet dit.</p>
      </header>

      <div className="focus-grid">
        <section className={"focus-card focus-timer phase-" + phase + (paused ? " is-paused" : "")} aria-label="Timer">
          <div className="focus-top">
            <div className="tt-seg" role="radiogroup" aria-label="Soort timer">
              {(["pomo", "stopwatch"] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={(running ? timer!.mode : mode) === m} className={(running ? timer!.mode : mode) === m ? "on" : ""} disabled={running} onClick={() => setMode(m)}>
                  {m === "pomo" ? "Pomo" : <><TimerIcon aria-hidden /> Stopwatch</>}
                </button>
              ))}
            </div>
            <button type="button" className={"btn ghost small focus-gear" + (showSettings ? " active" : "")} aria-expanded={showSettings} onClick={() => setShowSettings((s) => !s)}>
              <Settings2 aria-hidden /> Instellingen
            </button>
          </div>

          {showSettings ? (
            <FocusSettingsForm settings={settings} preview={!(running && phase === "focus")} onSave={(patch) => act(() => saveFocusSettingsAction(patch))} onClose={() => setShowSettings(false)} />
          ) : (
            <>
              {!isStopwatch && !running && !waitingBreak && (
                <div className="focus-presets" role="radiogroup" aria-label="Hoe lang focussen">
                  {FOCUS_PRESETS.map((p) => (
                    <button key={p.key} type="button" role="radio" aria-checked={preset === p.key} className={"focus-preset" + (preset === p.key ? " on" : "")} disabled={busy} onClick={() => pickPreset(p.key)}>
                      <strong>{p.label}</strong>
                      <span>{p.sub}</span>
                    </button>
                  ))}
                  {!preset && (
                    <button type="button" role="radio" aria-checked className="focus-preset on" onClick={() => setShowSettings(true)}>
                      <strong>{settings.focusMinutes} min</strong>
                      <span>{settings.shortBreakMinutes} min pauze (eigen)</span>
                    </button>
                  )}
                </div>
              )}

              <div className="focus-ring" role="timer" aria-live="off" aria-label={`${label}: ${formatClock(shownMs)}`}>
                <svg viewBox="0 0 260 260" aria-hidden>
                  <circle cx="130" cy="130" r={R} className="focus-ring-bg" />
                  {!isStopwatch && <circle cx="130" cy="130" r={R} className="focus-ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - progress)} transform="rotate(-90 130 130)" />}
                </svg>
                <div className="focus-ring-text">
                  <span className="focus-phase">{paused ? "Pauze (stilgezet)" : label}</span>
                  <span className="focus-clock">{formatClock(shownMs)}</span>
                  {!isStopwatch && (
                    <span className="focus-cycle" aria-label={`${Math.min(timer?.cycle ?? 0, settings.longBreakEvery)} van ${settings.longBreakEvery} pomo's tot de lange pauze`}>
                      {Array.from({ length: settings.longBreakEvery }, (_, i) => (
                        <i key={i} className={i < (timer?.cycle ?? 0) ? "on" : ""} />
                      ))}
                    </span>
                  )}
                </div>
              </div>

              <TaskPicker task={task} onPick={(t) => void act(() => setFocusTaskAction(t?.id ?? null))} />

              <div className="focus-controls">
                {!running && !waitingBreak && (
                  <button type="button" className="btn primary focus-main" onClick={() => void start()} disabled={busy}>
                    <Play aria-hidden /> {isStopwatch ? "Start stopwatch" : "Start focus"}
                  </button>
                )}
                {waitingBreak && (
                  <>
                    <button type="button" className="btn primary focus-main" onClick={() => void start()} disabled={busy}>
                      <Play aria-hidden /> Start {PHASE_LABELS[phase].toLowerCase()} ({timer!.minutes} min)
                    </button>
                    <button type="button" className="btn" onClick={() => void act(() => skipBreakAction())} disabled={busy}>
                      <SkipForward aria-hidden /> Overslaan
                    </button>
                  </>
                )}
                {running && phase === "focus" && (
                  <>
                    {paused ? (
                      <button type="button" className="btn primary focus-main" onClick={() => void act(() => resumeFocusAction())} disabled={busy}>
                        <Play aria-hidden /> Doorgaan
                      </button>
                    ) : (
                      <button type="button" className="btn primary focus-main" onClick={() => void act(() => pauseFocusAction())} disabled={busy}>
                        <Pause aria-hidden /> Pauzeren
                      </button>
                    )}
                    <button type="button" className="btn" onClick={() => void stop()} disabled={busy}>
                      <Square aria-hidden /> Stoppen
                    </button>
                  </>
                )}
                {running && phase !== "focus" && (
                  <button type="button" className="btn primary focus-main" onClick={() => void act(() => skipBreakAction())} disabled={busy}>
                    <SkipForward aria-hidden /> Pauze overslaan
                  </button>
                )}
              </div>
              <p className="muted focus-hint">Spatie: starten, pauzeren en doorgaan.</p>
            </>
          )}
        </section>

        <div className="focus-side">
          <section className="focus-card" aria-labelledby="focus-overzicht">
            <h2 id="focus-overzicht">Overzicht</h2>
            <div className="focus-stats">
              <Stat label="Pomo's vandaag" value={String(stats.todayPomos)} />
              <Stat label="Focus vandaag" value={formatFocusTime(stats.todaySeconds)} />
              <Stat label="Totaal pomo's" value={String(stats.totalPomos)} />
              <Stat label="Totale focustijd" value={formatFocusTime(stats.totalSeconds)} />
            </div>
            {goal > 0 && (
              <div className="focus-goal">
                <div className="focus-goal-text">
                  <span>Dagdoel</span>
                  <span>
                    {stats.todayPomos >= goal ? <Check aria-hidden className="focus-goal-check" /> : null}
                    {Math.min(stats.todayPomos, goal)} van {goal} pomo&apos;s
                  </span>
                </div>
                <div className="focus-goal-bar" role="progressbar" aria-label="Dagdoel" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(stats.todayPomos, goal)}>
                  <span style={{ width: `${Math.min(100, (stats.todayPomos / goal) * 100)}%` }} />
                </div>
              </div>
            )}
          </section>

          <Records records={records} setRecords={setRecords} defaultMinutes={settings.focusMinutes} />
        </div>
      </div>

      <FocusCharts refreshKey={statKey} />
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="focus-stat">
      <span className="focus-stat-label">{label}</span>
      <span className="focus-stat-value">{value}</span>
    </div>
  );
}

/** Waaraan werk je? Een taak uit Notities & taken kiezen (zoeken), of weghalen. */
type Picked = { id: string; title: string };

function TaskPicker({ task, onPick, compact = false }: { task: Picked | null; onPick: (t: Picked | null) => void; compact?: boolean }) {
  if (task)
    return (
      <div className="focus-task">
        <span className="focus-task-chip">
          <ListTodo aria-hidden />
          <Link href={`/notities?notitie=${task.id}`}>{task.title}</Link>
          <button type="button" className="tt-menu-icon" aria-label="Taak weghalen" title="Taak weghalen" onClick={() => onPick(null)}>
            <X aria-hidden />
          </button>
        </span>
      </div>
    );
  return (
    <div className="focus-task">
      <Popover
        label="Waaraan werk je?"
        trigger={
          <>
            <ListTodo aria-hidden /> {compact ? "Taak kiezen (niet verplicht)" : "Waaraan werk je?"}
          </>
        }
        triggerClassName="btn ghost small focus-task-btn"
        width={320}
      >
        {(close) => <TaskList onPick={(t) => (close(), onPick(t))} />}
      </Popover>
    </div>
  );
}

function TaskList({ onPick }: { onPick: (t: Picked) => void }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => void focusTasksAction(q.trim() || undefined).then((r) => !stale && setTasks(r), () => !stale && setTasks([])), q ? 200 : 0);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);
  return (
    <div className="focus-task-pop">
      <label className="tt-search">
        <Search aria-hidden className="tt-add-icon" />
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className="tt-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek een taak" aria-label="Zoek een taak" />
      </label>
      <ul className="opt-list focus-task-list">
        {tasks === null && <li className="muted tt-menu-note">Laden…</li>}
        {tasks?.length === 0 && <li className="muted tt-menu-note">Geen open taken gevonden.</li>}
        {tasks?.map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => onPick({ id: t.id, title: t.title })}>
              <span className="focus-task-title">{t.title}</span>
              {t.list && <span className="muted focus-task-list-name">{t.list}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Focusrecord: per dag, van start tot eind, met focustijd en pomo's. */
function Records({
  records,
  setRecords,
  defaultMinutes,
}: {
  records: { records: FocusRecord[]; more: boolean };
  setRecords: (r: { records: FocusRecord[]; more: boolean }) => void;
  defaultMinutes: number;
}) {
  const [adding, setAdding] = useState(false);
  const today = vandaag();
  const nu = useRef(records);
  nu.current = records;
  const [loading, setLoading] = useState(false);
  const days = useMemo(() => {
    const out: { day: string; items: FocusRecord[]; seconds: number }[] = [];
    for (const r of records.records) {
      const d = amsterdam(new Date(r.startedAt)).day;
      let g = out.find((x) => x.day === d);
      if (!g) out.push((g = { day: d, items: [], seconds: 0 }));
      g.items.push(r);
      g.seconds += r.seconds;
    }
    return out;
  }, [records]);
  const time = (iso: string) => amsterdam(new Date(iso)).time;
  const remove = (record: FocusRecord) => {
    const zet = (lijst: FocusRecord[]) => setRecords({ ...nu.current, records: lijst });
    void haalWeg({
      apply: () => zet(nu.current.records.filter((x) => x.id !== record.id)),
      revert: () => zet([...nu.current.records.filter((x) => x.id !== record.id), record].sort((a, b) => b.startedAt.localeCompare(a.startedAt))),
      haal: async () => {
        const r = await deleteFocusRecordAction(record.id);
        if (r.ok) setFocusSnapshot(r.focus);
        return r;
      },
      weg: t("ongedaan2.focus.weg"),
      terug: t("ongedaan2.focus.terug"),
      scope: "focus",
      // De cijfers komen mee met de stand; veranderen die, dan haalt de pagina ook de records op.
      after: () => runFocus(getFocusAction()),
    });
  };
  return (
    <section className="focus-card" aria-labelledby="focus-records">
      <div className="focus-card-head">
        <h2 id="focus-records">Focusrecord</h2>
        {!adding && (
          <button type="button" className="btn ghost small" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Toevoegen
          </button>
        )}
      </div>
      {adding && <AddRecordForm defaultMinutes={defaultMinutes} onDone={() => setAdding(false)} />}
      {!days.length && <p className="muted">Nog geen focus. Start je eerste pomo; afgemaakte focus en alles vanaf 5 minuten komt hier.</p>}
      {days.map((g) => (
        <div key={g.day} className="focus-day">
          <h3>
            <span>{dayLabel(g.day, today)}</span>
            <span className="muted">{formatFocusTime(g.seconds)}</span>
          </h3>
          <ul>
            {g.items.map((r) => (
              <li key={r.id} className="focus-record">
                <span className="focus-record-time">
                  {time(r.startedAt)} – {time(r.endedAt)}
                </span>
                <span className="focus-record-title">
                  {r.mode === "stopwatch" ? "Stopwatch" : "Focus"}
                </span>
                <span className="focus-record-meta">
                  {r.pomos > 0 && (
                    <span className="focus-pomos" aria-label={`${r.pomos} pomo${r.pomos === 1 ? "" : "'s"}`}>
                      {Array.from({ length: Math.min(r.pomos, 6) }, (_, i) => (
                        <i key={i} aria-hidden />
                      ))}
                    </span>
                  )}
                  {formatFocusTime(r.seconds)}
                </span>
                <button
                  type="button"
                  className="tt-menu-icon focus-record-del"
                  aria-label="Verwijderen"
                  title="Verwijderen"
                  onClick={() => remove(r)}
                >
                  <Trash2 aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {records.more && (
        <button
          type="button"
          className="btn ghost small"
          disabled={loading}
          onClick={async () => {
            setLoading(true);
            try {
              const more = await focusRecordsAction(records.records[records.records.length - 1]?.startedAt);
              setRecords({ records: [...records.records, ...more.records], more: more.more });
            } finally {
              setLoading(false);
            }
          }}
        >
          Meer laden
        </button>
      )}
    </section>
  );
}

/** Focusinstellingen, zoals in TickTick. Bewaart per veld zodra je iets verandert. */
function FocusSettingsForm({ settings, preview, onSave, onClose }: { settings: FocusSettings; preview: boolean; onSave: (patch: Partial<FocusSettings>) => void; onClose: () => void }) {
  const num = (key: keyof typeof LIMITS, label: string, suffix: string) => (
    <label className="focus-field">
      <span>{label}</span>
      <span className="focus-num">
        <input
          type="number"
          inputMode="numeric"
          min={LIMITS[key][0]}
          max={LIMITS[key][1]}
          defaultValue={settings[key]}
          key={`${key}-${settings[key]}`}
          onBlur={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v !== settings[key]) onSave({ [key]: v });
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        {suffix}
      </span>
    </label>
  );
  // Alleen in een desktop-app die de timer buiten het venster kan tonen (vanaf 1.33.0).
  const [desktopApp, setDesktopApp] = useState<string | null>(null);
  useEffect(() => {
    const app = desktop();
    if (app?.setFocus) setDesktopApp(app.platform);
  }, []);
  const check = (key: "autoStartBreak" | "autoStartFocus" | "endSound" | "notify" | "menuBar", label: string, help: string) => (
    <label className="tt-check-label tt-setting">
      <input
        type="checkbox"
        checked={settings[key]}
        onChange={(e) => {
          onSave({ [key]: e.target.checked });
          if (key === "notify" && e.target.checked) askNotifications({ ...settings, notify: true });
          if (key === "endSound" && e.target.checked) playSound("focusEnd");
        }}
      />
      <span>
        <b>{label}</b>
        <span className="muted">{help}</span>
      </span>
    </label>
  );
  return (
    <div className="focus-settings">
      <h2>Focusinstellingen</h2>
      <div className="focus-fields">
        {num("focusMinutes", "Focus", "min")}
        {num("shortBreakMinutes", "Korte pauze", "min")}
        {num("longBreakMinutes", "Lange pauze", "min")}
        {num("longBreakEvery", "Lange pauze na", "pomo's")}
        {num("dailyGoal", "Dagdoel", "pomo's")}
      </div>
      <p className="muted focus-note">Een pomo is 25 minuten focus: 50 minuten telt als 2. Stop je eerder, dan telt de focustijd vanaf 5 minuten wel mee, maar zonder pomo.</p>
      {check("autoStartBreak", "Pauze vanzelf starten", "Na een focus begint de pauze meteen.")}
      {check("autoStartFocus", "Volgende focus vanzelf starten", "Na de pauze begint de volgende focus meteen (als Homebase open staat).")}
      {check("endSound", "Geluid aan het einde", "Een signaal als een focus of pauze klaar is.")}
      {check("notify", "Melding op je computer", "Ook als Homebase op de achtergrond staat.")}
      {desktopApp && check("menuBar", desktopApp === "darwin" ? "Timer in de menubalk" : "Timer in de taakbalk", desktopApp === "darwin" ? "De resterende tijd naast het Homebase-icoon bovenin je scherm." : "Een voortgangsbalk op Homebase in de taakbalk, en de tijd bij het icoon in het systeemvak.")}
      <label className="focus-field">
        <span>Achtergrondgeluid tijdens focus</span>
        <select
          value={settings.ambient}
          onChange={(e) => {
            const v = e.target.value as Ambient;
            onSave({ ambient: v });
            // Even laten horen hoe het klinkt (als er geen focus loopt; anders wisselt het meteen).
            if (preview) {
              setAmbient(v);
              setTimeout(() => setAmbient("none"), 2500);
            }
          }}
        >
          {AMBIENTS.map((a) => (
            <option key={a.key} value={a.key}>{a.label}</option>
          ))}
        </select>
      </label>
      <button type="button" className="btn small" onClick={onClose}>
        Klaar
      </button>
    </div>
  );
}

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * Een focusrecord achteraf toevoegen (zoals in TickTick): dag, van en tot (eindigt het vóór het begin, dan loopt het
 * door tot de volgende dag) en pomo of stopwatch. Zonder taak: focustijd wordt nooit per taak bijgehouden. De server
 * controleert op overlap.
 */
function AddRecordForm({ defaultMinutes, onDone }: { defaultMinutes: number; onDone: () => void }) {
  const init = useMemo(() => {
    const end = new Date();
    end.setMinutes(Math.floor(end.getMinutes() / 5) * 5, 0, 0);
    const start = new Date(end.getTime() - defaultMinutes * 60_000);
    return { day: dayKey(start), from: hm(start), to: hm(end) };
  }, [defaultMinutes]);
  const [mode, setMode] = useState<"pomo" | "stopwatch">("pomo");
  const [day, setDay] = useState(init.day);
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const start = from && day ? new Date(`${day}T${from}`) : null;
  let end = to && day ? new Date(`${day}T${to}`) : null;
  const overnight = Boolean(start && end && end <= start);
  if (start && end && overnight) end = new Date(end.getTime() + 86_400_000);
  const minutes = start && end ? Math.round((end.getTime() - start.getTime()) / 60_000) : 0;
  const pomos = manualPomos(minutes, mode);
  const tooShort = minutes < 5;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!start || !end || tooShort || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await addFocusRecordAction({ startedAt: start.toISOString(), endedAt: end.toISOString(), mode });
      if (!r.ok) return setError(r.error);
      setFocusSnapshot(r.focus);
      showToast(`Focusrecord toegevoegd: ${formatFocusTime(r.record.seconds)}${r.record.pomos ? `, ${r.record.pomos} pomo${r.record.pomos === 1 ? "" : "'s"}` : ""}`, { success: true });
      onDone();
    } catch {
      setError("Toevoegen is niet gelukt. Probeer het opnieuw.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="focus-add" onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && !document.querySelector(".popover") && (e.stopPropagation(), onDone())}>
      <div className="tt-seg" role="radiogroup" aria-label="Soort">
        {(["pomo", "stopwatch"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
            {m === "pomo" ? "Pomo" : "Stopwatch"}
          </button>
        ))}
      </div>
      <div className="focus-add-times">
        <label className="focus-field">
          <span>Dag</span>
          <DateInput value={day} max={dayKey(new Date())} onChange={(d) => d && setDay(d)} required autoFocus />
        </label>
        <label className="focus-field">
          <span>Van</span>
          <TimeInput value={from} onChange={setFrom} required />
        </label>
        <label className="focus-field">
          <span>Tot</span>
          <TimeInput value={to} onChange={setTo} required />
        </label>
      </div>
      <p className={"focus-add-preview" + (tooShort ? " warn" : "")} aria-live="polite">
        {tooShort
          ? "Minstens 5 minuten."
          : `${formatFocusTime(minutes * 60)}${mode === "pomo" ? ` · ${pomos} pomo${pomos === 1 ? "" : "'s"}` : " · geen pomo's (stopwatch)"}${overnight ? " · tot de volgende dag" : ""}`}
      </p>
      {error && (
        <p className="focus-add-error" role="alert">
          {error}
        </p>
      )}
      <div className="focus-add-actions">
        <button type="submit" className="btn primary small" disabled={busy || tooShort}>
          Toevoegen
        </button>
        <button type="button" className="btn ghost small" onClick={onDone}>
          Annuleren
        </button>
      </div>
    </form>
  );
}
