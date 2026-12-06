import "server-only";
import { createHmac } from "node:crypto";
import { isPrivateAddress, isWebhookUrl, type WebhookPayload } from "./webhook-model";

/**
 * Een webhook versturen (plan 4.7). De regels (welk adres mag, wat erin staat) staan in src/lib/webhook-model.ts.
 */

/** De handtekening in de kop X-Homebase-Signature: "sha256=" + HMAC-SHA256 van de body met de geheime sleutel. */
export function signWebhook(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

/** Verstuur het bericht. Geeft de HTTP-status terug; gooit bij een geweigerd adres, een time-out of een netwerkfout. */
export async function postWebhook(url: string, payload: WebhookPayload, secret?: string | null): Promise<number> {
  if (!isWebhookUrl(url)) throw new Error("Dit webhook-adres is niet toegestaan (alleen https naar een adres op internet).");
  const https = await import("node:https");
  const dns = await import("node:dns");
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Content-Length": String(Buffer.byteLength(body)),
    "User-Agent": "Homebase-Automatisering",
  };
  if (secret) headers["X-Homebase-Signature"] = signWebhook(body, secret);
  // Het adres dat DNS teruggeeft, controleren én gebruiken: zo kan een naam niet alsnog naar binnen wijzen.
  type Addr = { address: string; family: number };
  const lookup = (hostname: string, options: { all?: boolean }, cb: (err: Error | null, address?: string | Addr[], family?: number) => void) => {
    dns.lookup(hostname, { all: true }, (err, addrs) => {
      if (err) return cb(err);
      if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return cb(new Error("Dit webhook-adres wijst naar een intern netwerk; dat mag niet."));
      if (options?.all) return cb(null, addrs);
      cb(null, addrs[0].address, addrs[0].family);
    });
  };
  return new Promise<number>((resolve, reject) => {
    // agent: false: elke keer een nieuwe verbinding, dus elke keer het adres opnieuw controleren.
    const req = https.request(url, { method: "POST", headers, lookup: lookup as never, agent: false, timeout: 10_000 }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("De webhook antwoordde niet binnen 10 seconden.")));
    req.on("error", reject);
    req.end(body);
  });
}
