/**
 * Opmaak in updates (4.5): een klein, veilig stukje Markdown. Geen HTML: de tekst wordt omgezet naar een boom die
 * het scherm als React-elementen tekent, dus er kan niets anders in de pagina terechtkomen dan tekst en links.
 *
 * Wat werkt:
 * - **vet**, *cursief* (of _cursief_), ~~doorgehaald~~ en `code`
 * - [tekst](https://…) en losse https-links
 * - regels die beginnen met "- " of "* " worden een opsomming, met "1. " een genummerde lijst
 * - @Naam van wie genoemd is (alleen de namen die meegegeven worden)
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "b" | "i" | "s"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] }
  | { t: "mention"; name: string };

export type Block =
  | { t: "p"; lines: Inline[][] }
  | { t: "ul" | "ol"; items: Inline[][]; start?: number };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Alleen http(s): geen javascript:, data: en dergelijke. */
export function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function inline(text: string, names: string[], depth = 0): Inline[] {
  if (!text) return [];
  const mention = names.length ? `|@(${names.map(escape).join("|")})` : "";
  // Volgorde telt: code eerst (daarbinnen geen opmaak), dan links, dan opmaak.
  const re = new RegExp(
    "`([^`\\n]+)`" + // 1 code
      "|\\[([^\\]\\n]+)\\]\\((https?://[^\\s)]+)\\)" + // 2,3 link met tekst
      "|(https?://[^\\s<>]*[^\\s<>.,;:!?)\\]'\"])" + // 4 losse link (zonder leesteken aan het eind)
      "|\\*\\*(?=\\S)([^\\n]*?\\S)\\*\\*" + // 5 vet
      "|~~(?=\\S)([^\\n]*?\\S)~~" + // 6 doorgehaald
      "|(?<![\\w*])\\*(?=[^\\s*])([^*\\n]*?[^\\s*])\\*(?![\\w*])" + // 7 cursief met *
      "|(?<![\\w_])_(?=[^\\s_])([^_\\n]*?[^\\s_])_(?![\\w_])" + // 8 cursief met _
      mention, // 9 @naam
    "g",
  );
  const out: Inline[] = [];
  let last = 0;
  const push = (n: Inline) => {
    const prev = out.at(-1);
    if (n.t === "text" && prev?.t === "text") prev.v += n.v;
    else out.push(n);
  };
  const nested = (s: string) => (depth < 4 ? inline(s, names, depth + 1) : [{ t: "text" as const, v: s }]);
  for (const m of text.matchAll(re)) {
    if (m.index! > last) push({ t: "text", v: text.slice(last, m.index) });
    last = m.index! + m[0].length;
    if (m[1] != null) push({ t: "code", v: m[1] });
    else if (m[2] != null) {
      const href = safeHref(m[3]!);
      if (href) push({ t: "link", href, c: nested(m[2]) });
      else push({ t: "text", v: m[0] });
    } else if (m[4] != null) {
      const href = safeHref(m[4]);
      push(href ? { t: "link", href, c: [{ t: "text", v: m[4] }] } : { t: "text", v: m[4] });
    } else if (m[5] != null) push({ t: "b", c: nested(m[5]) });
    else if (m[6] != null) push({ t: "s", c: nested(m[6]) });
    else if (m[7] != null) push({ t: "i", c: nested(m[7]) });
    else if (m[8] != null) push({ t: "i", c: nested(m[8]) });
    else if (m[9] != null) push({ t: "mention", name: m[9] });
  }
  if (last < text.length) push({ t: "text", v: text.slice(last) });
  return out;
}

/** De tekst van een update als blokken (alinea's en lijsten). `names`: wie er genoemd is, om @Naam te herkennen. */
export function parseComment(text: string, names: string[] = []): Block[] {
  const sorted = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  const blocks: Block[] = [];
  let cur = null as Block | null;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = BULLET.exec(raw);
    const number = bullet ? null : NUMBER.exec(raw);
    if (bullet || number) {
      const content = inline((bullet ? bullet[1] : number![2])!, sorted);
      const kind = bullet ? "ul" : "ol";
      if (cur && cur.t === kind) cur.items.push(content);
      else {
        cur = kind === "ol" ? { t: "ol", items: [content], start: Number(number![1]) } : { t: "ul", items: [content] };
        blocks.push(cur);
      }
    } else if (!raw.trim()) {
      // Een lege regel sluit een alinea of lijst af.
      cur = null;
    } else if (cur && cur.t === "p") cur.lines.push(inline(raw, sorted));
    else {
      cur = { t: "p", lines: [inline(raw, sorted)] };
      blocks.push(cur);
    }
  }
  return blocks;
}

/** Platte tekst zonder opmaaktekens, voor meldingen, mails en de inbox. */
export function commentPlain(text: string): string {
  const flat = (xs: Inline[]): string => xs.map((x) => (x.t === "text" || x.t === "code" ? x.v : x.t === "mention" ? `@${x.name}` : flat(x.c))).join("");
  return parseComment(text)
    .map((b) => (b.t === "p" ? b.lines.map(flat).join("\n") : b.items.map((it, i) => `${b.t === "ol" ? `${(b.start ?? 1) + i}.` : "•"} ${flat(it)}`).join("\n")))
    .join("\n")
    .trim();
}

/** Korte samenvatting (meldingen): platte tekst, of de bijlagen als er geen tekst is. */
export function commentExcerpt(body: string, attachmentNames: string[] = [], max = 140): string {
  const plain = commentPlain(body).replace(/\s+/g, " ").trim();
  const text = plain || (attachmentNames.length ? `📎 ${attachmentNames.join(", ")}` : "");
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/**
 * Opmaak toevoegen rond de selectie in een tekstvak (Ctrl/⌘+B, I, de knoppen). Staat de selectie al tussen de
 * tekens, dan gaan ze eraf. Geeft de nieuwe tekst en selectie terug.
 */
export function wrapSelection(value: string, start: number, end: number, mark: string): { value: string; start: number; end: number } {
  const before = value.slice(0, start);
  const sel = value.slice(start, end);
  const after = value.slice(end);
  if (before.endsWith(mark) && after.startsWith(mark)) {
    return { value: before.slice(0, -mark.length) + sel + after.slice(mark.length), start: start - mark.length, end: end - mark.length };
  }
  if (sel.startsWith(mark) && sel.endsWith(mark) && sel.length >= mark.length * 2) {
    const inner = sel.slice(mark.length, sel.length - mark.length);
    return { value: before + inner + after, start, end: start + inner.length };
  }
  return { value: before + mark + sel + mark + after, start: start + mark.length, end: end + mark.length };
}

/** De geselecteerde regels een opsomming maken (of weer gewone regels). */
export function toggleList(value: string, start: number, end: number): { value: string; start: number; end: number } {
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const nl = value.indexOf("\n", end);
  const to = nl === -1 ? value.length : nl;
  const lines = value.slice(from, to).split("\n");
  const all = lines.every((l) => BULLET.test(l) || !l.trim());
  const next = lines.map((l) => (all ? l.replace(/^\s*[-*•]\s+/, "") : !l.trim() || BULLET.test(l) ? l : `- ${l}`)).join("\n");
  const out = value.slice(0, from) + next + value.slice(to);
  return { value: out, start: from, end: from + next.length };
}

/** Een link van de selectie maken: [selectie](url). Zonder selectie wordt de url de tekst. */
export function insertLink(value: string, start: number, end: number, url: string): { value: string; start: number; end: number } {
  const sel = value.slice(start, end).trim();
  const piece = sel ? `[${sel}](${url})` : url;
  const out = value.slice(0, start) + piece + value.slice(end);
  return { value: out, start: start + piece.length, end: start + piece.length };
}

/** Sommige browsers leveren een screenshot uitsluitend via items. Lees het bestand binnen het plak-event. */
export function pastedFiles(clipboard: Pick<DataTransfer, "files" | "items">): File[] {
  const files = Array.from(clipboard.files);
  if (files.length) return files;
  return Array.from(clipboard.items ?? []).flatMap(item => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    return file ? [file] : [];
  });
}
