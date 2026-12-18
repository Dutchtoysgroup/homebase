import { t } from "./teksten";

// Klein Nederlands nearest-neighbour-model. Karaktertrigrammen herkennen ook samenstellingen
// zoals buisdiameter. We trainen alleen op vaste voorbeelden, nooit op de werkdocumenten.
const examples = {
  diameter: ["diameter", "doorsnede", "doorsnee", "buitendiameter", "ø"],
  height: ["hoogte van het product", "hoog", "hoogte inclusief net", "totale hoogte", "instaphoogte"],
  width: ["breedte", "breed", "totale breedte", "is breed", "buitenbreedte"],
  length: ["lengte", "lang", "totale lengte", "lengte product"],
  depth: ["diepte", "diep", "diepte van het bad"],
  thickness: ["dikte", "dik", "wanddikte", "dikte van de rand"],
  weight: ["eigen gewicht", "weegt", "productgewicht", "nettogewicht", "gewicht van het product"],
  capacity: ["maximaal belastbaar tot", "maximaal gebruikersgewicht", "maximale belasting", "draagvermogen", "kan een gewicht dragen", "belastbaarheid", "max gewicht"],
  volume: ["waterinhoud", "inhoud", "volume", "capaciteit in liters"],
  power: ["vermogen", "motorvermogen", "stroomverbruik"],
  warranty: ["garantie", "garantietermijn", "fabrieksgarantie"],
  age: ["leeftijd", "geschikt vanaf", "kinderen vanaf", "jaar oud"],
};
const dimensions = {
  size: ["diameter", "height", "width", "length", "depth", "thickness"], mass: ["weight", "capacity"],
  volume: ["volume"], power: ["power"], time: ["warranty", "age"],
} as const;
type Dimension = keyof typeof dimensions;
type Attribute = keyof typeof examples | Dimension;

function features(text: string) {
  const tokens = text.toLowerCase().match(/[\p{L}ø]+/gu) ?? [];
  const keys = new Set<string>();
  for (const word of tokens) {
    if ((word.length < 3 && word !== "ø") || /^(van|een|het|met|voor|tot|bij|dan|per|dit|deze)$/.test(word)) continue;
    keys.add(word);
    const padded = "^" + word + "$";
    for (let i = 0; i + 3 <= padded.length; i++) keys.add(padded.slice(i, i + 3));
  }
  return keys;
}
const corpus = (Object.keys(examples) as (keyof typeof examples)[]).flatMap(label =>
  examples[label].map(text => ({ label, keys: features(text) })));
const weights = new Map<string, number>();
for (const { keys } of corpus) for (const k of keys) weights.set(k, (weights.get(k) ?? 0) + 1);
for (const [k, n] of weights) weights.set(k, (1 + Math.log(corpus.length / n)) ** 2);
const norm = (keys: Set<string>) => Math.sqrt([...keys].reduce((sum, k) => sum + (weights.get(k) ?? 0), 0));
const samples = corpus.map(s => ({ ...s, norm: norm(s.keys) }));

function predict(text: string, dimension: Dimension): Attribute {
  const allowed: readonly string[] = dimensions[dimension];
  if (allowed.length === 1) return dimensions[dimension][0];
  const keys = features(text);
  const length = norm(keys);
  let score = 0.35;
  let attribute: Attribute = dimension;
  if (length) for (const sample of samples) {
    if (!allowed.includes(sample.label)) continue;
    let dot = 0;
    for (const k of sample.keys) if (keys.has(k)) dot += weights.get(k)!;
    const similarity = dot / (length * sample.norm);
    if (similarity > score) { score = similarity; attribute = sample.label; }
  }
  return attribute;
}

const units: Record<string, [Dimension, number]> = {
  mm: ["size", 1], cm: ["size", 10], m: ["size", 1000], meter: ["size", 1000], centimeter: ["size", 10],
  g: ["mass", 1], gram: ["mass", 1], kg: ["mass", 1000], kilo: ["mass", 1000], kilogram: ["mass", 1000],
  ml: ["volume", 1], l: ["volume", 1000], liter: ["volume", 1000], w: ["power", 1], kw: ["power", 1000],
  jaar: ["time", 12], maanden: ["time", 1],
};
type Claim = { attribute: Attribute; dimension: Dimension; value: number; quote: string; literal: string };

export function productClaims(text: string) {
  const result: Claim[] = [];
  const seen = new Set<string>();
  for (const passage of text.slice(0, 200000).split(/\n+|(?<=[.!?;])\s+/)) {
    const matches = [...passage.matchAll(/(?<![\d.,])(\d{1,8}(?:[.,]\d{1,4})?)\s*(mm|cm|m|meter|centimeter|kg|g|kilogram|gram|kilo|ml|l|liter|w|kw|jaar|maanden)\b/gi)];
    for (const [i, match] of matches.entries()) {
      const [dimension, scale] = units[match[2].toLowerCase()];
      const start = match.index!, end = start + match[0].length;
      const previous = matches[i - 1];
      const prefix = passage.slice(Math.max(start - 65, previous ? previous.index! + previous[0].length : 0), start);
      const suffix = passage.slice(end, Math.min(end + 42, matches[i + 1]?.index ?? Infinity));
      const left = prefix.split(/[,;]|\ben\b/i).pop()!;
      const right = suffix.split(/[,;]|\ben\b/i)[0];
      let attribute = predict(left, dimension);
      if (attribute === dimension) attribute = predict(right, dimension);
      const value = Math.round(Number(match[1].replace(",", ".")) * scale * 10000) / 10000;
      const id = attribute + ":" + value;
      if (seen.has(id)) continue;
      seen.add(id);
      const quote = passage.slice(Math.max(0, start - 100), end + 100).trim();
      result.push({ attribute, dimension, value, quote, literal: match[0] });
      if (result.length >= 250) return result;
    }
  }
  return result;
}

// Sluit overeenkomende varianten eerst uit. Koppel een maat zonder label alleen
// als er in elk document maar één waarde van deze soort voorkomt.
export function compareClaims(left: Claim[], right: Claim[]) {
  const conflicts: { attribute: string; left: Claim; right: Claim }[] = [];
  for (const a of left) {
    const peers = right.filter(b => b.dimension === a.dimension);
    const own = left.filter(b => b.dimension === a.dimension);
    const fits = (x: Claim, y: Claim) => x.attribute === y.attribute ||
      (peers.length === 1 && own.length === 1 && [x.attribute, y.attribute].includes(x.dimension));
    if (peers.some(b => fits(a, b) && a.value === b.value)) continue;
    for (const b of peers) {
      if (!fits(a, b) || own.some(c => fits(c, b) && c.value === b.value)) continue;
      const label = a.attribute === a.dimension ? b.attribute : a.attribute;
      conflicts.push({ attribute: t(`product.${label}`), left: a, right: b });
      if (conflicts.length === 50) return conflicts;
    }
  }
  return conflicts;
}
