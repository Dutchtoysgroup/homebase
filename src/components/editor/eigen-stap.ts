import type { UndoManager } from "yjs";

/**
 * Een wijziging die de app zelf in de tekst zet (een to-do van een regel, een nieuw bord), los van wat je net typte: dan
 * kan Ctrl+Z precies die ene wijziging terugdraaien (PB-9). Geeft terug hoeveel stappen het in de editor zijn.
 */
export function eigenStap(um: UndoManager | undefined, doe: () => void): number {
  um?.stopCapturing();
  const voor = um?.undoStack.length ?? 0;
  doe();
  um?.stopCapturing();
  return Math.max(0, (um?.undoStack.length ?? 0) - voor);
}

/** Die stappen terug, zonder ze met Opnieuw weer op te roepen: wat erbij hoorde, is dan weg. */
export function stappenTerug(um: UndoManager | undefined, stappen: number) {
  for (let i = 0; i < stappen; i++) um?.undo();
  um?.clear(false, true);
}
