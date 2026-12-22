"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { naWeghalen, stapIn } from "@/lib/lijst-toetsen";

/**
 * De actieve regel van een lijst met toetsen (docs/ux-visie.md 3.2, batch 4Q), voor Mijn werk en de gewone Inbox.
 *
 * - Roving focus: alleen de actieve regel (of de eerste) staat in de Tab-volgorde; de knoppen en links in de andere
 *   regels krijgen tabindex -1, die van de actieve regel blijven bereikbaar met Tab. Dat zetten we in de DOM en niet
 *   in elk subcomponent (menu's, datumkiezers, links), en we houden het bij als React de lijst opnieuw tekent.
 * - De focus valt nooit op `body`: verdwijnt de regel (of het venster eruit) terwijl je met het toetsenbord werkte,
 *   dan gaat de focus naar dezelfde regel als die er nog is, anders naar de volgende (of de vorige).
 * - Met de muis verandert er niets: na een klik herstellen we geen focus en tonen we niets nieuws.
 *
 * De volgorde komt van het scherm zelf (`rij` is een selector), zodat dichte vakken en filters vanzelf meetellen.
 */
export function useLijstFocus({ root, rij, id }: { root: RefObject<HTMLElement | null>; rij: string; id: (el: HTMLElement) => string | undefined }) {
  const [actief, setActiefState] = useState<string | null>(null);
  const actiefRef = useRef<string | null>(null);
  const rijRef = useRef<HTMLElement | null>(null);
  const laatsteFocus = useRef<HTMLElement | null>(null);
  const binnen = useRef(false);
  const toetsenbord = useRef(false);
  const volgorde = useRef<string[]>([]);

  const setActief = useCallback((key: string | null) => {
    actiefRef.current = key;
    setActiefState(key);
  }, []);

  const rijen = useCallback((): HTMLElement[] => [...(root.current?.querySelectorAll<HTMLElement>(rij) ?? [])], [root, rij]);
  const ids = useCallback(() => rijen().map((el) => id(el) ?? "").filter(Boolean), [rijen, id]);
  const zoek = useCallback((key: string | null) => (key ? rijen().find((el) => id(el) === key) ?? null : null), [rijen, id]);

  /** De regel waar de focus nu in staat (of null): daar werken de actietoetsen op. */
  const rijMetFocus = useCallback((): HTMLElement | null => {
    const a = document.activeElement as HTMLElement | null;
    const r = a?.closest<HTMLElement>(rij) ?? null;
    return r && root.current?.contains(r) ? r : null;
  }, [root, rij]);

  /** Maak deze regel actief en zet de focus erop. */
  const ga = useCallback(
    (key: string | null) => {
      const el = zoek(key);
      if (!el) return false;
      setActief(key);
      rijRef.current = el;
      el.focus({ preventScroll: true });
      el.scrollIntoView?.({ block: "nearest" });
      return true;
    },
    [zoek, setActief],
  );

  /** j/k: één regel verder. Geeft false als er geen regels zijn (dan doet de toets het gewone). */
  const stap = useCallback(
    (richting: 1 | -1) => {
      const lijst = ids();
      if (!lijst.length) return false;
      const huidig = rijMetFocus();
      const van = huidig ? id(huidig) ?? null : actiefRef.current && lijst.includes(actiefRef.current) ? actiefRef.current : null;
      return ga(stapIn(lijst, van, richting));
    },
    [ids, rijMetFocus, id, ga],
  );

  /** Naar de actieve regel (of de eerste), bijvoorbeeld na de skip-link. */
  const naarLijst = useCallback(() => {
    const lijst = ids();
    return ga(actiefRef.current && lijst.includes(actiefRef.current) ? actiefRef.current : lijst[0] ?? null);
  }, [ids, ga]);

  /** Roving tabindex: de actieve regel 0, de rest -1; knoppen in andere regels uit de Tab-volgorde. */
  const zetTabs = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const alle = rijen();
    const stop = alle.find((r) => id(r) === actiefRef.current) ?? alle[0] ?? null;
    for (const r of alle) r.tabIndex = r === stop ? 0 : -1;
    for (const c of el.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")) {
      if (c.matches(rij)) continue;
      const eigenaar = c.parentElement?.closest<HTMLElement>(rij);
      if (!eigenaar || !el.contains(eigenaar)) continue;
      if (eigenaar === stop) {
        if (c.dataset.rov) {
          c.removeAttribute("tabindex");
          delete c.dataset.rov;
        }
      } else if (!c.dataset.rov && !c.hasAttribute("tabindex")) {
        c.setAttribute("tabindex", "-1");
        c.dataset.rov = "1";
      }
    }
  }, [root, rijen, rij, id]);

  /** De focus viel weg (regel weg, venster dicht): terug naar dezelfde regel, of de volgende. Alleen na toetsen. */
  const herstel = useCallback(() => {
    const a = document.activeElement;
    if (a && a !== document.body && (a as HTMLElement).isConnected) return;
    if (!toetsenbord.current || !binnen.current || !laatsteFocus.current || laatsteFocus.current.isConnected) return;
    const nu = ids();
    if (rijRef.current?.isConnected && root.current?.contains(rijRef.current)) {
      laatsteFocus.current = rijRef.current;
      rijRef.current.focus({ preventScroll: true });
      return;
    }
    ga(naWeghalen(volgorde.current, nu, actiefRef.current));
  }, [ids, ga, root]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const opFocus = (e: FocusEvent) => {
      const doel = e.target as HTMLElement | null;
      if (!doel) return;
      const r = doel.closest<HTMLElement>(rij);
      if (r && el.contains(r)) {
        binnen.current = true;
        laatsteFocus.current = doel;
        rijRef.current = r;
        const key = id(r) ?? null;
        if (key !== actiefRef.current) setActief(key);
      } else if (binnen.current && doel.closest(".popover, [role='dialog'], [role='menu']")) {
        // Een venster uit de regel (datumkiezer, menu): als dat dichtgaat, hoort de focus terug in de lijst.
        laatsteFocus.current = doel;
      } else binnen.current = false;
    };
    const opToets = () => (toetsenbord.current = true);
    const opMuis = () => (toetsenbord.current = false);
    document.addEventListener("focusin", opFocus);
    document.addEventListener("keydown", opToets, true);
    document.addEventListener("pointerdown", opMuis, true);
    const kijk = new MutationObserver(() => {
      herstel();
      zetTabs();
      volgorde.current = ids();
    });
    kijk.observe(el, { childList: true, subtree: true, characterData: true });
    kijk.observe(document.body, { childList: true });
    zetTabs();
    volgorde.current = ids();
    return () => {
      document.removeEventListener("focusin", opFocus);
      document.removeEventListener("keydown", opToets, true);
      document.removeEventListener("pointerdown", opMuis, true);
      kijk.disconnect();
    };
  }, [root, rij, id, setActief, herstel, zetTabs, ids]);

  useEffect(() => zetTabs(), [actief, zetTabs]);

  return { actief, ga, stap, naarLijst, rijMetFocus };
}

/** Enter en Spatie zijn voor de knop of link waar de focus op staat; de lijst neemt ze alleen op de regel zelf. */
export function opRegelZelf(e: KeyboardEvent | undefined, rij: HTMLElement | null): boolean {
  return Boolean(rij && (!e || e.target === rij));
}

/** Toetsen horen niet bij de lijst als je in een venster, menu of het itempaneel zit. */
export function inVenster(e: KeyboardEvent | undefined): boolean {
  const doel = e?.target as HTMLElement | null;
  return Boolean(doel?.closest?.(".item-panel, .popover, [role='dialog'], [role='menu'], [role='listbox']"));
}
