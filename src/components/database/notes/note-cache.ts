import type { CachedNote } from "./shared";

/**
 * De limiet geldt voor de lengte van de Base64-tekst, niet voor het hele venster.
 * Eén notitie kan meerdere bewaarrondes hebben als je hem snel opnieuw opent.
 * Tot de laatste bevestiging mogen eigen wijzigingen nooit uit de cache vallen.
 * De servertijd blijft onafhankelijk, alleen de server kent de juiste versie.
 */
export function createNoteCache(maxCount = 32, maxChars = 4 * 1024 * 1024) {
  const local = new Map<string, CachedNote>();
  const pending = new Map<string, number>();
  const recent = new Map<string, CachedNote>();
  let chars = 0;

  function remove(id: string) {
    const note = recent.get(id);
    if (!note) return;
    chars -= note.state?.length ?? 0;
    recent.delete(id);
  }

  function set(id: string, note: CachedNote) {
    remove(id);
    if (pending.has(id)) {
      local.set(id, note);
    } else {
      local.delete(id);
      const length = note.state?.length ?? 0;
      // Een uitzonderlijk grote notitie kan nog steeds open in de editor.
      if (length <= maxChars) {
        recent.set(id, note);
        chars += length;
        while (recent.size > maxCount || chars > maxChars) {
          const oldest = recent.keys().next();
          if (oldest.done) break;
          remove(oldest.value);
        }
      }
    }
    return note;
  }

  return {
    has(id: string) { return local.has(id) || recent.has(id); },
    get(id: string) {
      const note = recent.get(id);
      if (!note) return local.get(id);
      recent.delete(id);
      recent.set(id, note);
      return note;
    },
    set,
    beginSave(id: string) {
      pending.set(id, (pending.get(id) ?? 0) + 1);
      const existing = recent.get(id);
      if (existing) set(id, existing);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        const remaining = pending.get(id)! - 1;
        if (remaining) pending.set(id, remaining);
        else {
          pending.delete(id);
          const note = local.get(id);
          if (note) set(id, note);
        }
      };
    },
  };
}
