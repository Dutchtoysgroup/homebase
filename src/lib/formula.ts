/**
 * Formules in databases. Een eigen, kleine taal met een eigen parser: geen eval, geen toegang tot
 * iets buiten de rij. Werkt in de browser (direct bijwerken terwijl je typt) en op de server.
 *
 *   prop("Prijs") * prop("Aantal")
 *   if(prop("Klaar"), "✓", "nog " + dateBetween(prop("Deadline"), today(), "days") + " dagen")
 *   concat(prop("Voornaam"), " ", prop("Achternaam"))
 *
 * Waarden: getal, tekst, waar/onwaar, datum ({ start: "2026-12-03" }), lijst (meerkeuze, personen, relaties) of leeg.
 * Operatoren: + - * / % == != < <= > >= and or not (ook && || !). + plakt tekst aan elkaar.
 */

export type FValue = number | string | boolean | { start: string; end?: string | null } | FValue[] | null;

export class FormulaError extends Error {}

// --- Lexer ----------------------------------------------------------------------------------

type Token =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "id"; v: string }
  | { t: "op"; v: string }
  | { t: "(" | ")" | "," };

function lex(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i))!;
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'" || c === "“" || c === "”") {
      const close = c === "“" ? "”" : c;
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== close && !(close === "”" && src[j] === '"')) {
        if (src[j] === "\\" && j + 1 < src.length) { s += src[j + 1]; j += 2; continue; }
        s += src[j++];
      }
      if (j >= src.length) throw new FormulaError("Een tekst tussen aanhalingstekens is niet afgesloten.");
      out.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_À-ɏ]/.test(c)) {
      const m = /^[A-Za-z_À-ɏ][\wÀ-ɏ]*/.exec(src.slice(i))!;
      const w = m[0];
      const lw = w.toLowerCase();
      if (lw === "and" || lw === "en") out.push({ t: "op", v: "&&" });
      else if (lw === "or" || lw === "of") out.push({ t: "op", v: "||" });
      else if (lw === "not" || lw === "niet") out.push({ t: "op", v: "!" });
      else out.push({ t: "id", v: w });
      i += w.length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) { out.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/%<>!=".includes(c)) { out.push({ t: "op", v: c === "=" ? "==" : c }); i++; continue; }
    if (c === "(" || c === ")" || c === ",") { out.push({ t: c }); i++; continue; }
    throw new FormulaError(`Onbekend teken "${c}".`);
  }
  return out;
}

// --- Parser (naar een boom) ------------------------------------------------------------------

export type Node =
  | { k: "lit"; v: FValue }
  | { k: "call"; name: string; args: Node[] }
  | { k: "un"; op: string; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node };

const PRECEDENCE: Record<string, number> = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };

export function parseFormula(src: string): Node {
  if (src.length > 2000) throw new FormulaError("De formule is te lang.");
  const toks = lex(src);
  let pos = 0;
  const peek = () => toks[pos];
  const expect = (t: Token["t"]) => {
    if (peek()?.t !== t) throw new FormulaError(t === ")" ? "Er mist een sluithaakje." : `Verwacht "${t}".`);
    pos++;
  };
  let depth = 0;
  const unary = (): Node => {
    const tk = peek();
    if (tk?.t === "op" && (tk.v === "-" || tk.v === "!")) { pos++; return { k: "un", op: tk.v, a: unary() }; }
    return primary();
  };
  const primary = (): Node => {
    if (++depth > 60) throw new FormulaError("De formule is te diep genest.");
    try {
      const tk = toks[pos++];
      if (!tk) throw new FormulaError("De formule houdt te vroeg op.");
      if (tk.t === "num" || tk.t === "str") return { k: "lit", v: tk.v };
      if (tk.t === "(") { const e = expr(0); expect(")"); return e; }
      if (tk.t === "id") {
        const lw = tk.v.toLowerCase();
        if (lw === "true" || lw === "waar") return { k: "lit", v: true };
        if (lw === "false" || lw === "onwaar") return { k: "lit", v: false };
        if (peek()?.t !== "(") throw new FormulaError(`"${tk.v}" is geen functie. Bedoel je prop("${tk.v}")?`);
        pos++;
        const args: Node[] = [];
        if (peek()?.t !== ")") {
          args.push(expr(0));
          while (peek()?.t === ",") { pos++; args.push(expr(0)); }
        }
        expect(")");
        return { k: "call", name: lw, args };
      }
      throw new FormulaError("Hier verwacht ik een waarde.");
    } finally {
      depth--;
    }
  };
  const expr = (min: number): Node => {
    let left = unary();
    for (;;) {
      const tk = peek();
      if (tk?.t !== "op" || !(tk.v in PRECEDENCE) || PRECEDENCE[tk.v] < min) break;
      pos++;
      const right = expr(PRECEDENCE[tk.v] + 1);
      left = { k: "bin", op: tk.v, a: left, b: right };
    }
    return left;
  };
  const tree = expr(0);
  if (pos < toks.length) throw new FormulaError("Na het einde van de formule staat nog iets.");
  return tree;
}

/** Welke velden een formule leest (voor afhankelijkheden). */
export function referencedProps(node: Node, out = new Set<string>()): Set<string> {
  if (node.k === "call") {
    if (node.name === "prop" && node.args[0]?.k === "lit" && typeof node.args[0].v === "string") out.add(node.args[0].v);
    node.args.forEach((a) => referencedProps(a, out));
  } else if (node.k === "un") referencedProps(node.a, out);
  else if (node.k === "bin") { referencedProps(node.a, out); referencedProps(node.b, out); }
  return out;
}

// --- Uitrekenen ------------------------------------------------------------------------------

const isDate = (v: FValue): v is { start: string } => !!v && typeof v === "object" && !Array.isArray(v) && "start" in v;
const toDate = (v: FValue) => (isDate(v) ? new Date(v.start.length > 10 ? v.start : v.start + "T00:00") : typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v.length > 10 ? v : v + "T00:00") : null);
const pad = (n: number) => String(n).padStart(2, "0");
const fromDate = (d: Date, withTime = false) => ({ start: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${withTime ? `T${pad(d.getHours())}:${pad(d.getMinutes())}` : ""}` });

// Bij een export gebruiken duizenden cellen dezelfde tijdzone. Bewaar alleen
// de laatste formatter, nooit de datum of de uitkomst van een formule.
let lastFormatter: { zone: string; format: Intl.DateTimeFormat } | undefined;

/**
 * Nu als datum(+tijd), in een tijdzone (op de server: Nederlandse tijd) of anders op de eigen klok (in de browser).
 * Zo is today() om 00:30 in Nederland ook op een server in UTC al de nieuwe dag.
 */
export function stampIn(d: Date, timeZone: string | undefined, withTime: boolean): { start: string } {
  if (!timeZone) return fromDate(d, withTime);
  if (lastFormatter?.zone !== timeZone) {
    lastFormatter = {
      zone: timeZone,
      format: new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    };
  }
  const p = Object.fromEntries(
    lastFormatter.format.formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { start: `${p.year}-${p.month}-${p.day}${withTime ? `T${p.hour}:${p.minute}` : ""}` };
}

/** Een moment als "muurklok" (de getoonde datum en tijd, zonder zomer- of wintertijd), om in kalenderdagen te rekenen. */
const wall = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());

// Eén formatter voor de hele kolom. Houd ook de uitvoer voor ongeldige datums gelijk.
let dateLabel: Intl.DateTimeFormat | undefined;
export function toText(v: FValue): string {
  if (v === null) return "";
  if (Array.isArray(v)) return v.map(toText).join(", ");
  if (isDate(v)) {
    const d = toDate(v)!;
    dateLabel ??= new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric" });
    const s = Number.isNaN(d.getTime()) ? d.toString() : dateLabel.format(d);
    return v.start.length > 10 ? `${s} ${v.start.slice(11, 16)}` : s;
  }
  if (typeof v === "boolean") return v ? "waar" : "onwaar";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6).replace(".", ",");
  return v;
}
const toNum = (v: FValue): number => {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v.replace(",", ".")))) return Number(v.replace(",", "."));
  if (Array.isArray(v)) return v.length;
  throw new FormulaError(`"${toText(v)}" is geen getal.`);
};
const truthy = (v: FValue): boolean => !(v === null || v === false || v === 0 || v === "" || (Array.isArray(v) && v.length === 0));
const isEmptyV = (v: FValue) => v === null || v === "" || (Array.isArray(v) && v.length === 0);

const UNITS: Record<string, number> = {
  minutes: 60_000, minuten: 60_000, hours: 3_600_000, uren: 3_600_000, days: 86_400_000, dagen: 86_400_000,
  weeks: 604_800_000, weken: 604_800_000,
};

function addUnits(d: Date, n: number, unit: string): Date {
  const u = unit.toLowerCase();
  const r = new Date(d);
  if (u === "months" || u === "maanden") r.setMonth(r.getMonth() + n);
  else if (u === "years" || u === "jaren") r.setFullYear(r.getFullYear() + n);
  // Dagen en weken in kalenderdagen: op de dag van de zomer- of wintertijd is een dag 23 of 25 uur.
  else if (u === "days" || u === "dagen") r.setDate(r.getDate() + n);
  else if (u === "weeks" || u === "weken") r.setDate(r.getDate() + 7 * n);
  else if (UNITS[u]) r.setTime(r.getTime() + n * UNITS[u]);
  else throw new FormulaError(`Onbekende eenheid "${unit}". Gebruik days, weeks, months, years, hours of minutes.`);
  return r;
}

function compare(a: FValue, b: FValue): number {
  if (isDate(a) && isDate(b)) return a.start < b.start ? -1 : a.start > b.start ? 1 : 0;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = toText(a), sb = toText(b);
  return sa.localeCompare(sb, "nl");
}

export interface FormulaContext {
  /** Waarde van een veld op naam (zoals prop("Naam")), al in leesbare vorm: optienamen, personennamen, titels. */
  prop: (name: string) => FValue;
  now?: Date;
  /** now() en today() in deze tijdzone (de server geeft "Europe/Amsterdam"); zonder: de eigen klok (browser). */
  timeZone?: string;
}

const FUNCTIONS = [
  "prop", "if", "concat", "length", "lower", "upper", "contains", "empty", "round", "floor", "ceil", "abs", "min", "max", "sum",
  "now", "today", "dateadd", "datebetween", "formatdate", "year", "month", "day", "tonumber", "format", "replace", "join", "trim",
] as const;
export const FORMULA_FUNCTIONS: readonly string[] = FUNCTIONS;

export function evaluate(node: Node, ctx: FormulaContext, steps = { n: 0 }): FValue {
  if (++steps.n > 20_000) throw new FormulaError("De formule doet te veel werk.");
  const ev = (n: Node) => evaluate(n, ctx, steps);
  switch (node.k) {
    case "lit":
      return node.v;
    case "un": {
      const a = ev(node.a);
      return node.op === "-" ? -toNum(a) : !truthy(a);
    }
    case "bin": {
      if (node.op === "&&") return truthy(ev(node.a)) && truthy(ev(node.b));
      if (node.op === "||") return truthy(ev(node.a)) || truthy(ev(node.b));
      const a = ev(node.a), b = ev(node.b);
      switch (node.op) {
        case "+":
          if (typeof a === "number" && typeof b === "number") return a + b;
          if (isDate(a) && typeof b === "number") return fromDate(addUnits(toDate(a)!, b, "days"));
          return toText(a) + toText(b);
        case "-":
          if (isDate(a) && typeof b === "number") return fromDate(addUnits(toDate(a)!, -b, "days"));
          return toNum(a) - toNum(b);
        case "*": return toNum(a) * toNum(b);
        case "/": {
          const d = toNum(b);
          if (d === 0) throw new FormulaError("Delen door nul.");
          return toNum(a) / d;
        }
        case "%": return toNum(a) % toNum(b);
        case "==": return compare(a, b) === 0 && (a === null) === (b === null);
        case "!=": return !(compare(a, b) === 0 && (a === null) === (b === null));
        case "<": return compare(a, b) < 0;
        case "<=": return compare(a, b) <= 0;
        case ">": return compare(a, b) > 0;
        case ">=": return compare(a, b) >= 0;
      }
      throw new FormulaError(`Onbekende operator ${node.op}.`);
    }
    case "call": {
      const args = node.args;
      const need = (n: number, m = n) => {
        if (args.length < n || args.length > m) throw new FormulaError(`${node.name}() verwacht ${n === m ? n : `${n} tot ${m}`} waarde${m === 1 ? "" : "n"}.`);
      };
      switch (node.name as (typeof FUNCTIONS)[number]) {
        case "prop": {
          need(1);
          const name = ev(args[0]);
          if (typeof name !== "string") throw new FormulaError('prop() verwacht een veldnaam tussen aanhalingstekens, zoals prop("Prijs").');
          return ctx.prop(name);
        }
        case "if":
          need(3);
          return truthy(ev(args[0])) ? ev(args[1]) : ev(args[2]);
        case "concat": return args.map((a) => toText(ev(a))).join("");
        case "join": {
          need(2);
          const list = ev(args[0]);
          return (Array.isArray(list) ? list : [list]).map(toText).join(toText(ev(args[1])));
        }
        case "length": { need(1); const v = ev(args[0]); return Array.isArray(v) ? v.length : toText(v).length; }
        case "lower": need(1); return toText(ev(args[0])).toLowerCase();
        case "upper": need(1); return toText(ev(args[0])).toUpperCase();
        case "trim": need(1); return toText(ev(args[0])).trim();
        case "replace": need(3); return toText(ev(args[0])).split(toText(ev(args[1]))).join(toText(ev(args[2])));
        case "contains": {
          need(2);
          const hay = ev(args[0]), needle = ev(args[1]);
          if (Array.isArray(hay)) return hay.some((x) => toText(x).toLowerCase() === toText(needle).toLowerCase());
          return toText(hay).toLowerCase().includes(toText(needle).toLowerCase());
        }
        case "empty": need(1); return isEmptyV(ev(args[0]));
        case "round": {
          need(1, 2);
          const f = 10 ** (args[1] ? toNum(ev(args[1])) : 0);
          return Math.round(toNum(ev(args[0])) * f) / f;
        }
        case "floor": need(1); return Math.floor(toNum(ev(args[0])));
        case "ceil": need(1); return Math.ceil(toNum(ev(args[0])));
        case "abs": need(1); return Math.abs(toNum(ev(args[0])));
        case "min":
        case "max":
        case "sum": {
          const nums = args.flatMap((a) => { const v = ev(a); return Array.isArray(v) ? v : [v]; }).filter((v) => !isEmptyV(v)).map(toNum);
          if (node.name === "sum") return nums.reduce((x, y) => x + y, 0);
          if (!nums.length) return null;
          return node.name === "min" ? Math.min(...nums) : Math.max(...nums);
        }
        case "now": need(0); return stampIn(ctx.now ?? new Date(), ctx.timeZone, true);
        case "today": need(0); return stampIn(ctx.now ?? new Date(), ctx.timeZone, false);
        case "dateadd": {
          need(3);
          const d = toDate(ev(args[0]));
          if (!d) return null;
          return fromDate(addUnits(d, toNum(ev(args[1])), toText(ev(args[2]))));
        }
        case "datebetween": {
          need(3);
          const a = toDate(ev(args[0])), b = toDate(ev(args[1]));
          if (!a || !b) return null;
          const unit = toText(ev(args[2])).toLowerCase();
          if (unit === "months" || unit === "maanden") return (a.getFullYear() - b.getFullYear()) * 12 + (a.getMonth() - b.getMonth());
          if (unit === "years" || unit === "jaren") return a.getFullYear() - b.getFullYear();
          if (!UNITS[unit]) throw new FormulaError(`Onbekende eenheid "${unit}".`);
          // Dagen en weken op de klok zoals je hem ziet (een nacht met zomer- of wintertijd telt als een hele dag);
          // uren en minuten als echt verstreken tijd.
          const calendar = UNITS[unit] >= UNITS.days;
          return Math.trunc(((calendar ? wall(a) : a.getTime()) - (calendar ? wall(b) : b.getTime())) / UNITS[unit]);
        }
        case "formatdate": need(1); return toText(ev(args[0]));
        case "year": { need(1); const d = toDate(ev(args[0])); return d ? d.getFullYear() : null; }
        case "month": { need(1); const d = toDate(ev(args[0])); return d ? d.getMonth() + 1 : null; }
        case "day": { need(1); const d = toDate(ev(args[0])); return d ? d.getDate() : null; }
        case "tonumber": { need(1); const v = ev(args[0]); return isEmptyV(v) ? null : toNum(v); }
        case "format": need(1); return toText(ev(args[0]));
      }
      throw new FormulaError(`Onbekende functie ${node.name}(). Beschikbaar: ${FUNCTIONS.join(", ")}.`);
    }
  }
}
