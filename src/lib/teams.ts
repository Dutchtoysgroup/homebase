/**
 * Berichten in een Teams-kanaal (plan 4.12, besluit 5 december 2026: alleen kanaalberichten). Een teamlead maakt in
 * Teams bij het kanaal een workflow "Post to a channel when a webhook request is received" en plakt de link in de
 * automatisering. Geen extra rechten in Azure nodig. Puur: geen netwerk hier, zie automations.ts voor het versturen.
 */

/** Alleen links van Microsoft (Power Automate / Teams), zodat de server nergens anders naartoe kan posten. */
const TEAMS_HOSTS = [".logic.azure.com", ".powerplatform.com", ".webhook.office.com"];

export function isTeamsWorkflowUrl(value: string): boolean {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  const host = u.hostname.toLowerCase();
  return TEAMS_HOSTS.some((h) => host.endsWith(h) && host.length > h.length);
}

/** De link ingekort voor schermen en logboek: alleen de host, de rest is geheim (wie hem heeft, kan posten). */
export function maskTeamsUrl(value: string): string {
  try {
    return `${new URL(value).hostname}/…`;
  } catch {
    return "…";
  }
}

/** Een Adaptive Card zoals Teams-workflows en (oude) inkomende webhooks hem verwachten. */
export function teamsPayload(input: { message: string; boardTitle: string; itemTitle: string | null; link: string; automation: string }) {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: input.itemTitle ? `${input.itemTitle} · ${input.boardTitle}` : input.boardTitle, weight: "Bolder", wrap: true },
            { type: "TextBlock", text: input.message, wrap: true },
            { type: "TextBlock", text: `Automatisering: ${input.automation}`, isSubtle: true, size: "Small", wrap: true },
          ],
          actions: [{ type: "Action.OpenUrl", title: "Openen in Homebase", url: input.link }],
        },
      },
    ],
  };
}
