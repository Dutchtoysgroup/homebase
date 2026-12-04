import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { UPDATE_REMINDERS, type UpdateReminder } from "./update-reminder";
import { DIGESTS, parseDeadlineMail, type DeadlineMail, type Digest } from "./digest-model";

/** Persoonlijke instellingen. Gelden overal waar je inlogt (web en desktop-app). */
export interface Settings {
  /** Pagina's in leesbreedte in plaats van over de hele breedte. */
  narrowPages: boolean;
  /** Desktop-app: hoe vaak je een melding krijgt om bij te werken. */
  updateReminder: UpdateReminder;
  /** Melding in Homebase de dag vóór en op de dag van een deadline. */
  deadlineReminders: boolean;
  /** Herinneringen over je eigen to-do's (vandaag en morgen) ook per mail. */
  reminderEmail: boolean;
  /** Deadlinemails over items waar jij eigenaar van bent (R53): zoals het team, altijd of nooit. */
  deadlineMail: DeadlineMail;
  /** Overzichtsmail: uit, dagelijks of wekelijks. */
  digest: Digest;
  /** Taken van borden en gedeelde databases waar je bij staat ook in Notities & taken, Overzicht en herinneringen. */
  showAssigned: boolean;
}

/** Onbekende of lege waarden worden de standaard ("elke"). */
export function parseUpdateReminder(v: unknown): UpdateReminder {
  return (UPDATE_REMINDERS as readonly unknown[]).includes(v) ? (v as UpdateReminder) : "elke";
}

export function parseDigest(v: unknown): Digest {
  return (DIGESTS as readonly unknown[]).includes(v) ? (v as Digest) : "uit";
}

export async function getSettings(user: CurrentUser): Promise<Settings> {
  const row = await db.query.users.findFirst({
    where: eq(users.id, user.id),
    columns: { narrowPages: true, updateReminder: true, deadlineReminders: true, reminderEmail: true, deadlineMail: true, digest: true, showAssigned: true },
  });
  if (!row) throw new AccessError("Dit account bestaat niet.");
  return {
    narrowPages: row.narrowPages,
    updateReminder: parseUpdateReminder(row.updateReminder),
    deadlineReminders: row.deadlineReminders,
    reminderEmail: row.reminderEmail,
    deadlineMail: parseDeadlineMail(row.deadlineMail),
    digest: parseDigest(row.digest),
    showAssigned: row.showAssigned,
  };
}

export async function setSettings(user: CurrentUser, patch: Partial<Settings>): Promise<Settings> {
  if (!user.active) throw new AccessError();
  const set: Partial<{ narrowPages: boolean; updateReminder: UpdateReminder; deadlineReminders: boolean; reminderEmail: boolean; deadlineMail: DeadlineMail; digest: Digest; showAssigned: boolean }> = {};
  if (patch.narrowPages !== undefined) set.narrowPages = patch.narrowPages;
  if (patch.updateReminder !== undefined) set.updateReminder = parseUpdateReminder(patch.updateReminder);
  if (patch.deadlineReminders !== undefined) set.deadlineReminders = patch.deadlineReminders;
  if (patch.reminderEmail !== undefined) set.reminderEmail = patch.reminderEmail;
  if (patch.deadlineMail !== undefined) set.deadlineMail = parseDeadlineMail(patch.deadlineMail);
  if (patch.digest !== undefined) set.digest = parseDigest(patch.digest);
  if (patch.showAssigned !== undefined) set.showAssigned = patch.showAssigned;
  if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, user.id));
  return getSettings(user);
}

/** De korte rondleiding (R4): al gezien? Leeg = hij start bij het volgende bezoek. */
export async function tourDone(user: CurrentUser): Promise<boolean> {
  const row = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { tourDoneAt: true } });
  return Boolean(row?.tourDoneAt);
}

export async function setTourDone(user: CurrentUser, done: boolean): Promise<void> {
  await db.update(users).set({ tourDoneAt: done ? new Date() : null }).where(eq(users.id, user.id));
}
