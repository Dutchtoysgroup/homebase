import { eenParam } from "./veilig-terug";

/**
 * Wat een ander programma met Homebase deelt (share_target in manifest.ts): `/vastleggen?title=…&text=…&url=…`. Het
 * wordt de tekst waar Snel vastleggen mee begint; bewaren doe je altijd zelf. De titel wordt de eerste regel. Veel
 * programma's zetten de titel of de link ook al in de tekst; dan staat hij er maar één keer in.
 */
const MAX = 5000; // Zoveel mag Snel vastleggen bewaren (capture.ts).

export function gedeeldeTekst(params: Record<string, string | string[] | undefined>): string | undefined {
  const lees = (naam: string) => (eenParam(params[naam]) ?? "").replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n\t]/gu, "").trim();
  const [titel, tekst, link] = [lees("title"), lees("text"), lees("url")];
  const delen = [
    tekst.includes(titel) || titel === link ? "" : titel.replace(/\s+/g, " "),
    tekst,
    tekst.includes(link) ? "" : link,
  ].filter(Boolean);
  return delen.join("\n").slice(0, MAX).trim() || undefined;
}
