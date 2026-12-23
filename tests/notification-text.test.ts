import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { notificationHref, notificationLine, notificationText, reminderSentence } from "@/lib/notification-text";
import { describe as describeMelding } from "@/components/NotificationText";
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

describe("herinneringen heten overal hetzelfde (IB-12)", () => {
  const zelf: NotificationItem = { ...base, kind: "reminder", details: { when: "set", due: "2026-12-20", note: true } };
  const morgen: NotificationItem = { ...base, kind: "reminder", details: { when: "tomorrow", day: "2026-12-20", time: "09:00" } };
  const vandaag: NotificationItem = { ...base, kind: "reminder", details: { when: "today", day: "2026-12-19" } };

  it("een zelfgezette herinnering is geen deadline van morgen", () => {
    expect(reminderSentence(zelf)).toEqual({ voor: "Herinnering: ", na: "", extra: "deadline 20 dec" });
    expect(notificationText(zelf)).toEqual({ title: "Herinnering", body: "Plan · deadline 20 dec" });
    expect(notificationLine(zelf)).toBe("Herinnering: Plan");
    expect(reminderSentence({ details: { when: "set" } }).extra).toBeNull();
  });

  it("de deadline van vandaag of morgen, met het tijdstip", () => {
    expect(reminderSentence(morgen)).toEqual({ voor: "Morgen is de deadline van ", na: "", extra: "09:00" });
    expect(notificationText(morgen)).toEqual({ title: "Deadline morgen", body: "Plan om 09:00" });
    expect(notificationLine(vandaag)).toBe("Vandaag deadline: Plan");
    expect(notificationText(vandaag)).toEqual({ title: "Deadline vandaag", body: "Plan" });
  });
});

describe("de bel en de Inbox: dezelfde zinnen, met opmaak", () => {
  const html = (n: NotificationItem) => renderToStaticMarkup(createElement("p", null, describeMelding(n).text));
  it("zet de namen op hun plek in de zin", () => {
    expect(html(base)).toBe("<p>Liv noemde je in <b>Plan</b></p>");
    expect(html({ ...base, details: { team: "Marketing", comment: true, excerpt: "Kijk" } })).toContain("noemde <b>@Marketing</b> in een update bij <b>Plan</b>");
    expect(html({ ...base, kind: "share", details: { level: "edit" } })).toBe("<p>Liv deelde <b>Plan</b> met je (bewerken)</p>");
    expect(html({ ...base, kind: "staleBoard", details: { days: 120 } })).toBe("<p>Het bord <b>Plan</b> is 120 dagen niet bijgewerkt. Archiveren?</p>");
    expect(html({ ...base, kind: "assigned", actorName: null, pageTitle: null })).toBe("<p>Iemand zette je bij een pagina waar je niet (meer) bij kunt</p>");
  });
});
