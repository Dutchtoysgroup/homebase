/**
 * Automatisering: een webhook aanroepen (de regels; versturen staat in src/lib/webhook.ts) (plan 4.7). Homebase stuurt een POST met JSON naar een https-adres van buiten,
 * bijvoorbeeld Power Automate, Zapier of Make.
 *
 * Veiligheid: de server mag niet zomaar overal naartoe (SSRF). Alleen https op poort 443, geen adressen binnen het
 * eigen netwerk (ook niet als een naam daar via DNS naartoe wijst: het opgezochte adres wordt gecontroleerd en
 * gebruikt), geen omleidingen volgen en na 10 seconden opgeven. Een geheime sleutel ondertekent het bericht.
 */

/** 4 = IPv4, 6 = IPv6, 0 = geen IP-adres (zonder node:net, zodat dit ook in de browser werkt). */
function isIP(s: string): 0 | 4 | 6 {
  if (/^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(s)) return 4;
  if (s.includes(":") && /^[0-9a-f:.]+$/i.test(s)) return 6;
  return 0;
}

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa", ".intranet", ".corp"];

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Een adres binnen een eigen netwerk, de machine zelf, of iets wat geen gewoon internetadres is. */
export function isPrivateAddress(raw: string): boolean {
  const ip = raw.replace(/^\[|\]$/g, "").toLowerCase();
  const kind = isIP(ip);
  if (kind === 4) return ipv4Private(ip);
  if (kind !== 6) return true;
  if (ip === "::" || ip === "::1") return true;
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  if (/^::ffff:/.test(ip) || /^64:ff9b:/.test(ip)) return true;
  const first = parseInt(ip.split(":")[0] || "0", 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
}

/** Mag een automatisering naar dit adres posten? (De DNS-controle volgt bij het versturen.) */
export function isWebhookUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  if (u.port && u.port !== "443") return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return false;
  if (isIP(host.replace(/^\[|\]$/g, ""))) return !isPrivateAddress(host);
  return host.includes(".");
}

/** Voor wie de automatisering niet mag wijzigen: alleen de host, de rest kan een sleutel bevatten. */
export function maskWebhookUrl(raw: string): string {
  try {
    return `https://${new URL(raw).host}/…`;
  } catch {
    return "https://…";
  }
}

export interface WebhookPayload {
  event: "automation";
  sentAt: string;
  automation: { id: string; name: string };
  board: { id: string; title: string; url: string };
  item: { id: string; title: string; url: string; values: Record<string, string> } | null;
  actor: { name: string };
  message: string;
}

export function webhookPayload(input: Omit<WebhookPayload, "event" | "sentAt">, now = new Date()): WebhookPayload {
  return { event: "automation", sentAt: now.toISOString(), ...input };
}

