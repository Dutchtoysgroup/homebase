import { describe, expect, it } from "vitest";
import { notificationHref, notificationLine, notificationText } from "@/lib/notification-text";
import type { NotificationItem } from "@/lib/notifications";

const base: NotificationItem = { id: "1", kind: "mention", createdAt: new Date().toISOString(), read: false, actorName: "Liv", pageId: "p1", pageTitle: "Plan", spaceId: null, spaceName: null, details: null, saved: false, itemOf: null, canReply: false };

describe("meldingen als tekst voor de desktop-apps", () => {
  it("beschrijft elke soort in gewone zinnen", () => {
    expect(notificationText(base)).toEqual({ title: "Liv noemde je", body: "In Plan" });
    expect(notificationText({ ...base, kind: "share", details: { level: "edit" } }).body).toBe("Plan (bewerken)");
    expect(notificationLine({ ...base, kind: "space", pageId: null, pageTitle: null, spaceId: "s1", spaceName: "Marketing" })).toBe("Liv voegde je toe aan Marketing");
    expect(notificationLine({ ...base, kind: "assigned", actorName: null })).toBe("Iemand zette je bij Plan");
  });

  it("noemt een pagina waar je niet meer bij kunt niet bij naam", () => {
    expect(notificationText({ ...base, pageId: null, pageTitle: null }).body).toBe("In een pagina waar je niet (meer) bij kunt");
  });

  it("linkt naar de pagina of de ruimte", () => {
    expect(notificationHref(base)).toBe("/p/p1");
    expect(notificationHref({ kind: "space", pageId: null, spaceId: "s1" })).toBe("/ruimte/s1");
    expect(notificationHref({ kind: "mention", pageId: null, spaceId: null })).toBeNull();
  });
});
