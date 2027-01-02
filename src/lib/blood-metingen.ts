/**
 * Homebase Blood tegen de Electron-app, voor de upgradepagina. Gemeten op 2 januari 2027 op een MacBook met M5 Pro:
 * Blood 0.2.0 tegen Electron 1.79.1, twaalf starts per app, mediaan. Alleen de twee groottes zijn van de versie waarin
 * meldingen, timer, sneltoets en updates erbij kwamen (naar boven afgerond).
 */
export interface Meting { electron: number; blood: number }

export const GROOTTE = { download: { electron: 225, blood: 0.2 }, app: { electron: 508, blood: 0.3 } } satisfies Record<string, Meting>; // MB
export const START = {
  venster: { electron: 1.43, blood: 0.26 },
  inhoud: { electron: 1.5, blood: 0.92 },
  klaar: { electron: 1.72, blood: 1.16 },
  traagst: { electron: 2.73, blood: 1.79 },
} satisfies Record<string, Meting>; // seconden
/** In rust: het gemiddelde van de twee metingen (185 en 175 tegen 125 en 136). */
export const GEHEUGEN = { open: { electron: 237, blood: 141 }, wissels: { electron: 274, blood: 186 }, rust: { electron: 180, blood: 131 } } satisfies Record<string, Meting>; // MB
export const REKENTIJD = { start: { electron: 0.98, blood: 0.66 }, wissels: { electron: 1.77, blood: 1.41 }, gpu: { electron: 0.16, blood: 0.07 } } satisfies Record<string, Meting>; // seconden
export const WISSEL: Meting = { electron: 0.09, blood: 0.08 }; // seconden

export const minder = (m: Meting) => Math.round((1 - m.blood / m.electron) * 100);
