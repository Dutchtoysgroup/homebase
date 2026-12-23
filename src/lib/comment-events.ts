/** Event waarmee de editor het reactiepaneel vraagt een gesprek over een stuk tekst te beginnen. */
export const COMMENT_ON_TEXT = "homebase:comment-on-text";
/** Er kwam ergens anders een update bij, of er ging er een weg (`detail`: de pagina): een open gesprek laadt opnieuw. */
export const COMMENTS_CHANGED = "homebase:comments-changed";
export interface CommentOnTextDetail {
  pageId: string;
  quote: string;
}

/**
 * Een geciteerd stuk tekst terugvinden in de editor en selecteren, zodat je ziet waar een reactie over gaat.
 * Zoekt in de tekst per blok; geeft false als de tekst er niet (meer) staat.
 */
export function revealQuote(quote: string): boolean {
  const root = document.querySelector(".bn-editor");
  if (!root) return false;
  const needle = quote.replace(/\s+/g, " ").trim();
  const blocks = root.querySelectorAll<HTMLElement>(".bn-inline-content");
  for (const block of blocks) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let text = "";
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push(n as Text);
      text += (n as Text).data;
    }
    const flat = text.replace(/\s/g, " ");
    // Een citaat kan over meerdere blokken lopen: dan zoeken we het eerste stuk.
    const probe = needle.slice(0, Math.min(needle.length, 80));
    const at = flat.indexOf(probe);
    if (at < 0) continue;
    const end = at + Math.min(needle.length, flat.length - at);
    const range = document.createRange();
    let pos = 0;
    for (const node of nodes) {
      const len = node.data.length;
      if (pos <= at && at <= pos + len) range.setStart(node, at - pos);
      if (pos <= end && end <= pos + len) {
        range.setEnd(node, end - pos);
        break;
      }
      pos += len;
    }
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    (range.startContainer.parentElement ?? block).scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
  }
  return false;
}
