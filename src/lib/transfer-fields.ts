function sameFields(fields: string[], known: string[]) {
  for (let i = 0; i < fields.length; i++) if (fields[i] !== known[i]) return false;
  return true;
}

/**
 * Veldnamen voor één overdracht, in de eigen volgorde van elke rij.
 * Per aantal velden komt meestal één vorm voor. Ook bij afwisselende
 * subitems en hoofditems hoeven we dan geen tekenreeks per rij te maken.
 */
export function transferFields() {
  const keys: string[][] = [];
  const indexes = new Map<string, number>();
  const recent = new Map<number, number>();
  function indexFor(fields: string[]) {
    const known = recent.get(fields.length);
    if (known !== undefined && sameFields(fields, keys[known]!)) return known;
    const signature = JSON.stringify(fields);
    let index = indexes.get(signature);
    if (index === undefined) {
      index = keys.push(fields) - 1;
      indexes.set(signature, index);
    }
    recent.set(fields.length, index);
    return index;
  }
  return { keys, indexFor };
}
