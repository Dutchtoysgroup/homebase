/**
 * Mail versturen uit de mailbox automation@dutchtoysgroup.com (MAIL_FROM). Twee manieren, net als in de andere
 * projecten van Dutch Toys Group:
 * - Microsoft Graph met een app-registratie die Mail.Send mag (MAIL_GRAPH_TENANT_ID, _CLIENT_ID, _CLIENT_SECRET);
 * - SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD).
 * Staat Graph ingesteld, dan gaat het via Graph. Zonder instellingen verstuurt de app geen mail. Zie docs/azure-setup.md, "Mail".
 * Bewust zonder "server-only" en zonder @/-imports, zodat scripts/test-mail.ts hem met gewone Node kan laden.
 */

export const DEFAULT_MAIL_FROM = "automation@dutchtoysgroup.com";

export type MailConfig =
  | { via: "graph"; from: string; fromName: string; tenantId: string; clientId: string; clientSecret: string }
  | { via: "smtp"; from: string; fromName: string; host: string; port: number; secure: boolean; user?: string; pass?: string };

export function mailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | null {
  const from = env.MAIL_FROM?.trim() || env.SMTP_USER?.trim() || DEFAULT_MAIL_FROM;
  const fromName = env.MAIL_FROM_NAME?.trim() || "Homebase";
  const tenantId = env.MAIL_GRAPH_TENANT_ID?.trim();
  const clientId = env.MAIL_GRAPH_CLIENT_ID?.trim();
  const clientSecret = env.MAIL_GRAPH_CLIENT_SECRET?.trim();
  if (tenantId && clientId && clientSecret) return { via: "graph", from, fromName, tenantId, clientId, clientSecret };
  const host = env.SMTP_HOST?.trim();
  if (host) {
    const port = Number(env.SMTP_PORT || 587);
    if (!Number.isInteger(port) || port <= 0) return null;
    const secure = env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465;
    return { via: "smtp", from, fromName, host, port, secure, user: env.SMTP_USER?.trim() || undefined, pass: env.SMTP_PASSWORD };
  }
  return null;
}

/** Afbeelding in de mail zelf, in de HTML aangeroepen als <img src="cid:contentId">. */
export interface InlineImage {
  contentId: string;
  name: string;
  contentType: string;
  base64: string;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  inlineImages?: readonly InlineImage[];
  /** Een uitnodiging (iCalendar met METHOD:REQUEST): Outlook toont de mail als afspraak met *Accepteren*. */
  invite?: string;
}

/** De mail als MIME-bericht (voor een uitnodiging: met een text/calendar-deel, zoals Outlook dat verwacht). */
export async function mimeOf(cfg: MailConfig, mail: Mail): Promise<Buffer> {
  const { default: MailComposer } = await import("nodemailer/lib/mail-composer");
  return new MailComposer({
    from: { name: cfg.fromName, address: cfg.from },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    ...(mail.invite ? { icalEvent: { method: "REQUEST", filename: "uitnodiging.ics", content: mail.invite } } : {}),
  })
    .compile()
    .build();
}

export class MailError extends Error {}

let graphToken: { key: string; token: string; expiresAt: number } | null = null;

async function getGraphToken(cfg: Extract<MailConfig, { via: "graph" }>): Promise<string> {
  const key = `${cfg.tenantId}:${cfg.clientId}`;
  if (graphToken?.key === key && Date.now() < graphToken.expiresAt - 60_000) return graphToken.token;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }).toString(),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) throw new MailError(`Graph-token geweigerd (${res.status})${data.error_description ? `: ${data.error_description.split("\r\n")[0]}` : ""}`);
  graphToken = { key, token: data.access_token, expiresAt: Date.now() + Number(data.expires_in ?? 3600) * 1000 };
  return data.access_token;
}

export async function sendMail(cfg: MailConfig, mail: Mail): Promise<void> {
  if (cfg.via === "graph" && mail.invite) {
    // Graph neemt ook een volledig MIME-bericht aan (base64, als text/plain); alleen zo komt de uitnodiging goed aan.
    const token = await getGraphToken(cfg);
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.from)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
      body: (await mimeOf(cfg, mail)).toString("base64"),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (res.status !== 202) throw new MailError(`Graph gaf status ${res.status} bij een uitnodiging`);
    return;
  }
  if (cfg.via === "graph") {
    const token = await getGraphToken(cfg);
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.from)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          subject: mail.subject,
          body: { contentType: "HTML", content: mail.html },
          toRecipients: [{ emailAddress: { address: mail.to } }],
          ...(mail.inlineImages?.length
            ? {
                attachments: mail.inlineImages.map((img) => ({
                  "@odata.type": "#microsoft.graph.fileAttachment",
                  name: img.name,
                  contentType: img.contentType,
                  contentBytes: img.base64,
                  contentId: img.contentId,
                  isInline: true,
                })),
              }
            : {}),
        },
        saveToSentItems: true,
      }),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    // Graph antwoordt met een lege 202; alleen die telt als verstuurd.
    if (res.status !== 202) {
      const detail = await res.json().then((j: { error?: { message?: string } }) => j.error?.message ?? "", () => "");
      throw new MailError(`Graph gaf status ${res.status}${detail ? `: ${detail}` : ""}`);
    }
    return;
  }
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
  await transport.sendMail({
    from: { name: cfg.fromName, address: cfg.from },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachments: mail.inlineImages?.map((img) => ({ filename: img.name, content: img.base64, encoding: "base64", contentType: img.contentType, cid: img.contentId })),
    ...(mail.invite ? { icalEvent: { method: "REQUEST", filename: "uitnodiging.ics", content: mail.invite } } : {}),
  });
}

/** Alleen voor tests. */
export function forgetMailToken() {
  graphToken = null;
}
