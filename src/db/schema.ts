import {
  pgSchema,
  date,
  uuid,
  text,
  boolean,
  timestamp,
  doublePrecision,
  jsonb,
  primaryKey,
  check,
  index,
  uniqueIndex,
  integer,
  customType,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { sql } from "drizzle-orm";

/** Alles staat in een eigen schema: op het DTG-dataplatform mag de app alleen in `app_homebase` iets maken. */
export const app = pgSchema("app_homebase");

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

/** Rechtenniveaus, van laag naar hoog. Volgorde staat ook in src/lib/permissions.ts. */
export const accessLevel = app.enum("access_level", ["read", "comment", "edit", "full"]);

/** Gewone pagina, database (met rijen) of rij in een database. */
export const pageKind = app.enum("page_kind", ["page", "database", "row"]);

/** Privé-ruimte (één per persoon) of teamruimte (bijvoorbeeld "Stagiairs" of de Social Media Hub). */
export const spaceKind = app.enum("space_kind", ["private", "team"]);

export const users = app.table(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Object-id uit Microsoft Entra ID. Leeg voor lokale testgebruikers. */
    entraOid: text("entra_oid").unique(),
    /** Account-id uit het Marketing-dashboard, doorgegeven door admin.dashboard-exit.com (SSO-ticket). */
    marketingId: text("marketing_id").unique(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    isAdmin: boolean("is_admin").notNull().default(false),
    active: boolean("active").notNull().default(true),
    /** Testgebruiker voor "Bekijk als" (regel 8 van de Entra-overstap): geen login, alleen door een beheerder te bekijken. */
    isTest: boolean("is_test").notNull().default(false),
    /** Bij een beheerder: de testgebruiker als wie hij nu kijkt (src/lib/test-users.ts). Leeg = zichzelf. */
    viewingAsId: uuid("viewing_as_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    /** Moment waarop iemand de privacymelding (beheerders kunnen alles inzien) heeft gezien. */
    privacyAcceptedAt: timestamp("privacy_accepted_at", { withTimezone: true }),
    /** De persoonlijke To Do-database (R36), aangemaakt met de stagiair-werkplek (R10). */
    todoPageId: uuid("todo_page_id"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** Instelling: pagina's smaller (leesbreedte) in plaats van over de hele breedte. */
    narrowPages: boolean("narrow_pages").notNull().default(false),
    /** Instelling desktop-app: hoe vaak je een melding krijgt om bij te werken ("elke", "tien" of "dagelijks"). */
    updateReminder: text("update_reminder").notNull().default("elke"),
    /** Instelling: melding in Homebase op de dag vóór en de dag van een deadline van jouw taken. */
    deadlineReminders: boolean("deadline_reminders").notNull().default(true),
    /** Instelling: herinneringen over je eigen to-do's (en wat vandaag en morgen moet) ook per mail. Standaard uit. */
    reminderEmail: boolean("reminder_email").notNull().default(false),
    /**
     * Instelling (R53): deadlinemails over items waar jij in een personenkolom staat. "team" = zoals het team van het bord
     * het heeft ingesteld (voorlopig uit tot de teamlead ze aanzet), "aan" = altijd, "uit" = nooit.
     */
    deadlineMail: text("deadline_mail").notNull().default("team"),
    /** Instelling: overzichtsmail "uit", "dagelijks" of "wekelijks" (maandagochtend). Standaard uit. */
    digest: text("digest").notNull().default("uit"),
    /** De startchecklist die deze gebruiker kreeg (src/lib/onboarding.ts); leeg = nog niet gekregen. */
    /** De notitiedatabase die /notities opent (TickTick-weergave). Leeg = bij het eerste bezoek zoeken of maken. */
    notesPageId: uuid("notes_page_id"),
    /** Kalender en taken uit de werkplek van vóór 1.28 (een lijst op het scherm Notities & taken). */
    calendarPageId: uuid("calendar_page_id"),
    /** Taken van borden en gedeelde databases waar je bij staat ook tonen in Notities & taken. Mijn werk, herinneringen en mails tonen ze altijd. */
    showAssigned: boolean("show_assigned").notNull().default(true),
    /** Uiterlijk (#49, src/lib/theme.ts): "systeem", "licht" of "donker". */
    theme: text("theme").notNull().default("systeem"),
    /** Uiterlijk (#49): het kleurschema; "groen" is de standaard. */
    colorScheme: text("color_scheme").notNull().default("groen"),
    /** Profielfoto (#45): versiesleutel voor de foto, bij oude foto’s de bestandsleutel. Leeg = initialen. Elke nieuwe foto krijgt een nieuwe sleutel. */
    avatarKey: text("avatar_key"),
    /** Focus (pomodoro): instellingen (src/lib/focus-model.ts, FocusSettings). Leeg = de standaard. */
    focusSettings: jsonb("focus_settings"),
    /** Focus: de timer die loopt of klaarstaat (FocusTimer). Leeg = niets. */
    focusTimer: jsonb("focus_timer"),
    /** Mijn dag (1.60): jouw eigen lijst voor één dag, in jouw volgorde ({ day, ids }, src/lib/day-plan-model.ts). */
    dayPlan: jsonb("day_plan"),
    onboardingPageId: uuid("onboarding_page_id"),
    /** Meldingen per mail (R12): per soort aan of uit. Leeg of een ontbrekende soort = uit. */
    notificationMail: jsonb("notification_mail"),
    /** Pushmeldingen en systeemmeldingen van de desktop-app per soort (4.5). Leeg = alles aan. */
    notificationPush: jsonb("notification_push"),
    /** Afwezig tot en met deze dag (R39), bijvoorbeeld vakantie. Leeg = aanwezig. */
    awayUntil: date("away_until", { mode: "string" }),
    /** Vertrekmoment voor de persoonlijke terugblik, tot de gebruiker die afsluit. */
    awayStartedAt: timestamp("away_started_at", { withTimezone: true, precision: 3 }),
    /** Wie je vervangt als je afwezig bent: krijgt dan ook je deadlinemails over items (R39). */
    standInId: uuid("stand_in_id"),
    /** Wanneer iemand de korte rondleiding (R4) afrondde of wegklikte. Leeg = hij start bij het volgende bezoek. */
    tourDoneAt: timestamp("tour_done_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

/** Kleine profielfoto’s apart van de gebruikersrij, zodat de sessie ze nooit mee ophaalt. */
export const avatarImages = app.table("avatar_images", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
});

/** Gebruikte SSO-tickets (jti), tegen hergebruik. Verlopen regels ruimt de inlogstap zelf op. */
export const ssoTickets = app.table("sso_tickets", {
  jti: text("jti").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * Eenmalige codes waarmee de desktop-app inlogt via de gewone browser (src/lib/desktop-login.ts). De browser krijgt
 * de code, de app wisselt hem in met de PKCE-verifier die alleen hij kent. Alleen de SHA-256 van de code staat hier.
 */
export const desktopLoginCodes = app.table("desktop_login_codes", {
  codeHash: text("code_hash").primaryKey(),
  userId: uuid("user_id").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  /** Hoe de browser was ingelogd toen de code werd gemaakt ("microsoft-entra-id", "sso", ...): de app neemt die route over. */
  loginVia: text("login_via"),
});

/**
 * Persoonlijke API-sleutels voor de API (/api/v1) en de MCP (/api/mcp). Een sleutel handelt namens zijn eigenaar en
 * kan precies wat die kan. Alleen de SHA-256 van de sleutel staat hier; de sleutel zelf ziet de gebruiker één keer.
 */
export const apiTokens = app.table(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    /** Eerste tekens van de sleutel (hb_xxxxxx), om hem in de lijst te herkennen. */
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash)],
);

/**
 * Persoonlijke agendafeed (R42): één geheime link per gebruiker om Mijn werk in Outlook te abonneren. Hier staat alleen
 * het id; het geheim in de link is een HMAC daarvan met AUTH_SECRET. Opnieuw maken = nieuw id, de oude link werkt niet meer.
 */
export const calendarFeeds = app.table("calendar_feeds", {
  userId: uuid("user_id").primaryKey(),
  feedId: uuid("feed_id").notNull().unique().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
});

/**
 * Meldingen (het belletje bovenin): iemand noemde je met @, deelde een pagina, voegde je toe aan een ruimte of zette
 * je in een persoonsveld. Eén regel per ontvanger.
 */
export const notifications = app.table(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    actorId: uuid("actor_id"),
    /** mention, share, space, assigned */
    kind: text("kind").notNull(),
    pageId: uuid("page_id"),
    spaceId: uuid("space_id"),
    details: jsonb("details"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Meegegaan in een meldingenmail (R12), of bekeken en overgeslagen. Leeg = nog niet behandeld. */
    mailedAt: timestamp("mailed_at", { withTimezone: true }),
    /** Bewaard in de inbox (4.5): blijft onder Bewaard staan, ook als hij gelezen is. */
    savedAt: timestamp("saved_at", { withTimezone: true }),
  },
  (t) => [
    index("notifications_saved_idx").on(t.userId, t.savedAt.desc()).where(sql`${t.savedAt} IS NOT NULL`),
    index("notifications_mail_idx").on(t.createdAt).where(sql`${t.mailedAt} IS NULL AND ${t.readAt} IS NULL`),
    index("notifications_user_idx").on(t.userId, t.createdAt.desc()),
    index("notifications_unread_idx").on(t.userId).where(sql`${t.readAt} IS NULL`),
    index("notifications_created_brin").using("brin", t.createdAt),
  ],
);

/**
 * OAuth voor de MCP-connector (Claude via een URL). Clients registreren zichzelf (RFC 7591), de gebruiker geeft
 * toestemming, en de client krijgt een kortlevende toegangssleutel plus een verversingssleutel. Alleen hashes.
 */
export const oauthClients = app.table("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  clientName: text("client_name"),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  applicationType: text("application_type"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oauthCodes = app.table("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull(),
  userId: uuid("user_id").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope").notNull(),
  resource: text("resource"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Eén regel per gekoppelde app per gebruiker ("koppeling"); verversen vervangt de sleutels in dezelfde regel. */
export const oauthTokens = app.table(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    clientId: text("client_id").notNull(),
    scope: text("scope").notNull(),
    accessHash: text("access_hash").notNull(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
    refreshHash: text("refresh_hash").notNull(),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** De code waarmee de koppeling is gemaakt; wordt die code nog eens ingewisseld, dan gaat deze koppeling dicht. */
    codeHash: text("code_hash"),
  },
  (t) => [uniqueIndex("oauth_tokens_access_idx").on(t.accessHash), uniqueIndex("oauth_tokens_refresh_idx").on(t.refreshHash), index("oauth_tokens_user_idx").on(t.userId)],
);

export const spaces = app.table(
  "spaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: spaceKind("kind").notNull(),
    name: text("name").notNull(),
    icon: text("icon"),
    /** Eigenaar van een privé-ruimte. Leeg bij teamruimtes. */
    ownerId: uuid("owner_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Gevuld = teamruimte in de prullenbak, samen met al zijn pagina's (zelfde tijdstip). */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by").references(() => users.id),
    /** Standaard van het team (R53): krijgen eigenaren van items een deadlinemail? Voorlopig uit tot de teamlead hem aanzet. */
    deadlineMail: boolean("deadline_mail").notNull().default(false),
    /** Hoeveel dagen vóór de deadline de eerste mail gaat (0 = alleen op de dag zelf). Op de dag zelf altijd. */
    deadlineMailDays: integer("deadline_mail_days").notNull().default(3),
    /** R32: de hele ruimte is niet bereikbaar via de API en de MCP (ook niet met een geldige sleutel). */
    apiBlocked: boolean("api_blocked").notNull().default(false),
  },
  (t) => [index("spaces_owner_idx").on(t.ownerId)],
);

/** Rol in een team (R52): een teamlead heeft altijd volledige toegang en mag werk van leden overdragen. */
export const spaceRole = app.enum("space_role", ["member", "lead"]);

/** Wie in een teamruimte zit, met welk niveau en welke rol. */
export const spaceMembers = app.table(
  "space_members",
  {
    spaceId: uuid("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    level: accessLevel("level").notNull().default("edit"),
    role: spaceRole("role").notNull().default("member"),
  },
  // Op gebruiker: de zijbalk zoekt "in welke ruimtes zit ik" bij elke weergave.
  (t) => [primaryKey({ columns: [t.spaceId, t.userId] }), index("space_members_user_idx").on(t.userId)],
);

export const pages = app.table(
  "pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id").notNull().references(() => spaces.id),
    parentId: uuid("parent_id").references((): AnyPgColumn => pages.id),
    kind: pageKind("kind").notNull().default("page"),
    /** Alleen bij databases: velden en weergaven (zie src/lib/db-model.ts). */
    dbSchema: jsonb("db_schema"),
    /** Alleen bij rijen: waarden per veld-id. */
    props: jsonb("props"),
    title: text("title").notNull().default(""),
    icon: text("icon"),
    /** Pagina over de volle breedte van het scherm, zoals in Notion. */
    fullWidth: boolean("full_width").notNull().default(false),
    /** R32: dit bord (of deze pagina) en alles eronder is niet bereikbaar via de API en de MCP. */
    apiBlocked: boolean("api_blocked").notNull().default(false),
    /** Volgorde tussen broertjes en zusjes. */
    position: doublePrecision("position").notNull().default(0),
    /** Losse kenmerken, zoals { type: "welcome" } voor de welkomstpagina die nog gevuld moet worden. */
    content: jsonb("content"),
    /** De inhoud van de editor als Yjs-document (zie src/lib/docs.ts). Leeg = lege pagina. */
    doc: bytea("doc"),
    /** Korte Yjs-statusvector voor toevoegingen. Verwijderingen zijn alleen in het document zichtbaar. */
    docSv: bytea("doc_sv"),
    /** Platte tekst van de inhoud, voor zoeken (R70). Wordt bij elke opslag opnieuw bepaald. */
    searchText: text("search_text").notNull().default(""),
    /**
     * Veldwaarden en updates als tekst, voor zoeken (R44): tekst, keuzes (op naam), personen (op naam) en de updates
     * bij de pagina. Bijgehouden door triggers in de database (migratie 0034), en elke nacht opnieuw opgebouwd.
     */
    extraText: text("extra_text").notNull().default(""),
    /** Zoekindex op titel (zwaarst), inhoud, en veldwaarden en updates, met Nederlandse woordstammen. */
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('dutch', coalesce(title, '')), 'A') || setweight(to_tsvector('dutch', coalesce(search_text, '')), 'B') || setweight(to_tsvector('dutch', coalesce(extra_text, '')), 'C')`,
    ),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    updatedBy: uuid("updated_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Gevuld = in de prullenbak (R63). */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by").references(() => users.id),
    /**
     * Wanneer iets veranderde dat een bord of tabel laat zien (titel, velden, plek, prullenbak, schema), voor "alleen
     * ophalen wat er veranderd is" (R5). Bijgehouden door een trigger in de database (migratie 0032), niet door de app;
     * wijzigingen in de tekst van een rij tellen niet mee.
     */
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** Alleen bij borden (R40): de eigenaar. Leeg = de maker. */
    ownerId: uuid("owner_id").references(() => users.id),
    /** Alleen bij borden (R40): gearchiveerd. Staat dan onder Gearchiveerd op Borden, en niet meer in Mijn werk. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by").references(() => users.id),
    /**
     * Alleen bij items (1.60): de groep waar het item stond toen het naar het archief ging, om het daar terug te zetten.
     * Bij items zeggen archivedAt en archivedBy wanneer en door wie (het archief van het bord toont dat).
     */
    archivedFrom: text("archived_from"),
    /** Alleen bij borden (R40): wanneer de eigenaar de vraag "Archiveren?" kreeg (of zei dat het bord nog in gebruik is). */
    staleNotifiedAt: timestamp("stale_notified_at", { withTimezone: true }),
    /**
     * Alleen bij je eigen to-do's (Notities, To Do): het item op een bord waar deze to-do bij hoort (1.50). Staat op de
     * to-do zelf, in je privé-database: het bord en je teamgenoten zien er niets van.
     */
    forItemId: uuid("for_item_id").references((): AnyPgColumn => pages.id, { onDelete: "set null" }),
  },
  (t) => [
    // Wat er in een database veranderde sinds een tijdstip (R5) en voor boom-/FK-opzoekingen op parent_id.
    index("pages_parent_changed_idx").on(t.parentId, t.changedAt),
    // Actieve rijen en subpagina's in volgorde zonder extra sorteer stap; slaat prullenbak en wortelpagina's over.
    index("pages_parent_active_idx").on(t.parentId, t.position, t.createdAt).where(sql`${t.deletedAt} IS NULL AND ${t.parentId} IS NOT NULL`),
    // Zijbalk en bordenoverzicht: alleen levende pagina's en databases (geen databaserijen, dus ~95% kleiner).
    index("pages_space_tree_idx").on(t.spaceId, t.position, t.createdAt).where(sql`${t.deletedAt} IS NULL AND ${t.kind} <> 'row'`),
    // "Recent bewerkt" op het overzicht: alleen levende pagina's/databases, zodat rijbewerkingen HOT-updates blijven.
    index("pages_space_updated_idx").on(t.spaceId, t.updatedAt.desc()).where(sql`${t.deletedAt} IS NULL AND ${t.kind} <> 'row'`),
    // Zoeken (R70): alleen levende pagina's; verwijderde pagina's nemen geen ruimte in de GIN-index in.
    index("pages_search_idx").using("gin", t.searchVector).where(sql`${t.deletedAt} IS NULL`),
    // Prullenbak: alleen verwijderde pagina's, nieuwste eerst; klein, want de meeste pagina's staan er niet in.
    index("pages_deleted_idx").on(t.deletedAt.desc()).where(sql`${t.deletedAt} IS NOT NULL`),
    // To-do's bij een item (1.50): klein, want alleen gekoppelde to-do's; ook nodig voor ON DELETE SET NULL.
    index("pages_for_item_idx").on(t.forItemId).where(sql`${t.forItemId} IS NOT NULL`),
  ],
);

/**
 * Verwijzingenindex (backlinks): welke pagina of rij verwijst naar welke pagina (in tekst of via een relatieveld).
 * Bijgehouden door een trigger in de database (migraties 0051 en 0052), zodat getBacklinks geen volledige tabelscan met
 * TOAST-decompressie op alle `doc`-kolommen meer hoeft te doen. De trigger staat sinds migratie 0052 alleen
 * verwijzingen naar bestaande pagina's toe (target_id is een foreign key), dus geen losse uuid's van gebruikers e.d.
 */
export const pageLinks = app.table(
  "page_links",
  {
    sourceId: uuid("source_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    targetId: uuid("target_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    via: text("via", { enum: ["tekst", "relatie"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.targetId, t.sourceId, t.via] }), index("page_links_source_idx").on(t.sourceId)],
);

/**
 * Werkindex: wie staat er in een personenkolom van welke rij. Bijgehouden door een trigger in de database
 * (migratie 0029), zodat elke manier van opslaan (scherm, API, automatisering, import) meetelt. Mijn werk, Overzicht,
 * herinneringen en de toegewezen items in Notities zoeken hier, in plaats van door alle rijen te bladeren.
 */
export const rowAssignees = app.table(
  "row_assignees",
  {
    rowId: uuid("row_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.rowId] }), index("row_assignees_row_idx").on(t.rowId)],
);

/** Een pagina delen met een collega (R04). Geldt ook voor alle subpagina's. */
export const pageGrants = app.table(
  "page_grants",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    level: accessLevel("level").notNull(),
    grantedBy: uuid("granted_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.userId] }), index("page_grants_user_idx").on(t.userId)],
);

/**
 * Een pagina, bord of notitie delen met een team (V2). Wie lid is van het team, heeft dit niveau; wie lid wordt, krijgt
 * het vanzelf, wie vertrekt, verliest het. Lezen gaat via de view `effective_page_grants` (zie hieronder), die dit en
 * het delen per persoon samenvoegt tot één niveau per persoon (het hoogste).
 */
export const pageTeamGrants = app.table(
  "page_team_grants",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    spaceId: uuid("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
    level: accessLevel("level").notNull(),
    grantedBy: uuid("granted_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.spaceId] }), index("page_team_grants_space_idx").on(t.spaceId)],
);

/**
 * Een hele notitielijst delen (docs/ux-voorstel-lijsten-delen.md): "deze lijst van dit bord is gedeeld met deze collega
 * of dit team". Wie wat mag, volgt uit de lijst waar de notitie nu in staat; bij de notities zelf staat niets. Nooit
 * volledige toegang: verwijderen en verder delen blijft bij de eigenaar. Lezen gaat via `effective_page_grants`, die
 * ook kijkt of de lijst nog bestaat en een notitielijst is. Schrijven doet alleen src/lib/lijst-delen.ts.
 */
export const listShares = app.table(
  "list_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    databaseId: uuid("database_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    /** Het keuzeveld met de lijsten, en de keuze (de lijst) zelf: id's uit `db_schema`. */
    propertyId: text("property_id").notNull(),
    optionId: text("option_id").notNull(),
    /** Precies één van de twee. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    spaceId: uuid("space_id").references(() => spaces.id, { onDelete: "cascade" }),
    level: accessLevel("level").notNull(),
    grantedBy: uuid("granted_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("list_grants_user_uq").on(t.databaseId, t.propertyId, t.optionId, t.userId).where(sql`user_id IS NOT NULL`),
    uniqueIndex("list_grants_space_uq").on(t.databaseId, t.propertyId, t.optionId, t.spaceId).where(sql`space_id IS NOT NULL`),
    index("list_grants_user_idx").on(t.userId),
    index("list_grants_space_idx").on(t.spaceId),
    check("list_grants_een_ontvanger", sql`(user_id IS NULL) <> (space_id IS NULL)`),
    check("list_grants_niveau", sql`level IN ('read', 'comment', 'edit')`),
  ],
);

/** Alleen wat per pagina gedeeld is, per persoon en per team samen. Zonder hele lijsten (migratie 0067). */
export const directPageGrants = app
  .view("direct_page_grants", {
    pageId: uuid("page_id").notNull(),
    userId: uuid("user_id").notNull(),
    level: accessLevel("level").notNull(),
  })
  .existing();

/** Welke notities iemand via een gedeelde lijst ziet, en via welke lijst. Alleen lezen (migratie 0067). */
export const listPageGrants = app
  .view("list_page_grants", {
    pageId: uuid("page_id").notNull(),
    userId: uuid("user_id").notNull(),
    level: accessLevel("level").notNull(),
    databaseId: uuid("database_id").notNull(),
    optionId: text("option_id").notNull(),
  })
  .existing();

/**
 * Alles wat via delen mag, samen: per pagina en persoon het hoogste niveau van delen per persoon, per team en per lijst.
 * Alleen lezen (migraties 0055 en 0067).
 */
export const effectivePageGrants = app
  .view("effective_page_grants", {
    pageId: uuid("page_id").notNull(),
    userId: uuid("user_id").notNull(),
    level: accessLevel("level").notNull(),
  })
  .existing();

/**
 * Rechten binnen een bord (zie src/lib/board-model.ts): per kolom of groep wie hem ziet en wie hem aanpast.
 * Staat los van het schema, zodat alleen wie volledige toegang heeft ze kan wijzigen. Geen regel = geen beperking.
 */
export const boardRules = app.table(
  "board_rules",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    /** column of group */
    targetType: text("target_type", { enum: ["column", "group"] }).notNull(),
    targetId: text("target_id").notNull(),
    /** Gebruikers-id's die hem zien; null = iedereen met toegang tot het bord. */
    viewers: jsonb("viewers").$type<string[] | null>(),
    /** Gebruikers-id's die hem aanpassen; null = iedereen die het bord mag bewerken. */
    editors: jsonb("editors").$type<string[] | null>(),
    updatedBy: uuid("updated_by").notNull().references(() => users.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.targetType, t.targetId] })],
);

/**
 * Overstapchecklist per bord (fase 7, plan 6.3): wat je na een import uit Monday opnieuw opzet. Wat Homebase zelf kan
 * zien (gedeeld, weergaven, deadline, automatiseringen) vinkt vanzelf af; de rest vink je zelf af (`done`). `notes`
 * bewaart wat de import niet kon overzetten. Zie src/lib/board-checklist-model.ts.
 */
export const boardChecklists = app.table("board_checklists", {
  pageId: uuid("page_id").primaryKey().references(() => pages.id, { onDelete: "cascade" }),
  source: text("source", { enum: ["monday", "hand"] }).notNull(),
  notes: jsonb("notes").$type<{ unknownPeople?: string[]; skippedColumns?: { name: string; count: number }[]; missingFiles?: string[] }>().notNull().default({}),
  done: jsonb("done").$type<string[]>().notNull().default([]),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Automatiseringen op een bord (zie src/lib/automation-model.ts en src/lib/automations.ts). */
export const boardAutomations = app.table(
  "board_automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    name: text("name").notNull().default(""),
    enabled: boolean("enabled").notNull().default(true),
    trigger: jsonb("trigger").notNull(),
    conditions: jsonb("conditions").notNull().default([]),
    actions: jsonb("actions").notNull(),
    /** R55: "subitem" = draait op subitems; leeg = op items. */
    level: text("level"),
    /** De acties draaien met de rechten van deze persoon. */
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    runCount: integer("run_count").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [
    index("board_automations_page_idx").on(t.pageId),
    index("board_automations_timed_idx").on(t.pageId).where(sql`${t.enabled} = true AND (${t.trigger} ->> 'type') IN ('dateArrives', 'recurring')`),
  ],
);

/**
 * Basislijn van een bord (fase 2b): het vastgelegde plan, per item begin en eind. Eén per bord; opnieuw vastleggen
 * vervangt hem. De tijdlijn toont hem als grijze balk onder de echte planning.
 */
export const boardBaselines = app.table("board_baselines", {
  pageId: uuid("page_id").primaryKey().references(() => pages.id, { onDelete: "cascade" }),
  rows: jsonb("rows").$type<Record<string, { start: string; end: string }>>().notNull(),
  takenBy: uuid("taken_by").notNull().references(() => users.id),
  takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Logboek: wat een automatisering deed (of waarom niet). Wordt na 60 dagen opgeruimd. */
export const automationRuns = app.table(
  "automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    automationId: uuid("automation_id").notNull().references(() => boardAutomations.id, { onDelete: "cascade" }),
    rowId: uuid("row_id"),
    /** ok, error of skipped */
    status: text("status").notNull(),
    message: text("message").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("automation_runs_automation_idx").on(t.automationId, t.at.desc()), index("automation_runs_at_brin").using("brin", t.at)],
);

/**
 * Reacties op een pagina, en updates op een item van een bord of database (zoals in Notion en Monday). Een reactie
 * zonder `parentId` begint een gesprek; antwoorden verwijzen naar die eerste reactie. Zie src/lib/comments.ts.
 */
export const comments = app.table(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => comments.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    /** Gebruikers-id's die met @ genoemd zijn. */
    mentions: jsonb("mentions").$type<string[]>().notNull().default([]),
    /** Naam van de automatisering die deze update schreef (anders leeg). */
    automation: text("automation"),
    /** Reactie op een stuk tekst: de geselecteerde tekst (alleen op de eerste reactie van een gesprek). */
    quote: text("quote"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    /** Alleen op de eerste reactie van een gesprek. */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    /** Teams (gedeelde ruimtes) die met @ genoemd zijn (4.5); hun leden staan ook in mentions. */
    teamMentions: jsonb("team_mentions").$type<string[]>().notNull().default([]),
    /** Vastgezet bovenaan (alleen op de eerste reactie van een gesprek). */
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    pinnedBy: uuid("pinned_by").references(() => users.id),
    /** Bijlagen: bestanden op de pagina ("id/naam") of https-links (Box, SharePoint), zoals in een bestandsveld. */
    attachments: jsonb("attachments").$type<string[]>().notNull().default([]),
  },
  (t) => [
    index("comments_page_idx").on(t.pageId, t.createdAt),
    index("comments_parent_idx").on(t.parentId),
    index("comments_open_threads_idx").on(t.pageId).where(sql`${t.parentId} IS NULL AND ${t.resolvedAt} IS NULL`),
  ],
);

/** Een besluit is een momentopname van de update, met per besluit hoogstens één opvolger. */
export const decisions = app.table(
  "decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => comments.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    reason: text("reason").notNull(),
    decidedBy: uuid("decided_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    replacesId: uuid("replaces_id").references((): AnyPgColumn => decisions.id, { onDelete: "set null" }),
  },
  (t) => [
    index("decisions_page_idx").on(t.pageId, t.createdAt),
    uniqueIndex("decisions_comment_idx").on(t.commentId),
    uniqueIndex("decisions_replaces_idx").on(t.replacesId),
  ],
);

/** Een duimpje op een update (4.5). */
export const commentLikes = app.table(
  "comment_likes",
  {
    commentId: uuid("comment_id").notNull().references(() => comments.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.userId] })],
);

/** Wanneer iemand de updates van een pagina of item voor het laatst zag (4.5: "gezien door"). */
export const updateReads = app.table(
  "update_reads",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.userId] })],
);

/** Tijdtriggers die al zijn afgegaan (per item en dag, of per periode), zodat ze maar één keer draaien. */
export const automationFired = app.table(
  "automation_fired",
  {
    automationId: uuid("automation_id").notNull().references(() => boardAutomations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.automationId, t.key] }), index("automation_fired_at_brin").using("brin", t.at)],
);

export const favorites = app.table(
  "favorites",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.pageId] })],
);

/** Teams die iemand bovenaan de zijbalk vastzet. Alleen voor diegene zelf, op elk apparaat gelijk. */
export const spacePins = app.table(
  "space_pins",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    spaceId: uuid("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.spaceId] })],
);

/**
 * Wanneer iemand een bord of pagina het laatst opende: één regel per paar, geen geschiedenis. Alleen voor de eigen
 * zijbalk (welke regels van een groot team blijven staan). Nergens zichtbaar voor een ander, ook niet voor een beheerder.
 */
export const pageVisits = app.table(
  "page_visits",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    visitedAt: timestamp("visited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.pageId] })],
);

/**
 * Inzagelog (R93): elke keer dat een beheerder iets bekijkt wat hij alleen via de beheerdersrol mag zien,
 * en elke beheeractie (zoals overdragen). Wordt nooit door de app verwijderd.
 */
export const auditLog = app.table(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").notNull().references(() => users.id),
    action: text("action").notNull(),
    pageId: uuid("page_id"),
    spaceId: uuid("space_id"),
    /** Van wie de inhoud is (bij inzage in een privé-ruimte). */
    subjectUserId: uuid("subject_user_id"),
    details: jsonb("details"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_at_idx").on(t.at), index("audit_log_subject_idx").on(t.subjectUserId)],
);

/** Soort feedback uit de feedbackknop: fout, wens of iets anders. */
export const feedbackKind = app.enum("feedback_kind", ["bug", "feature", "other"]);

/**
 * Verstuurde feedback. Het issue in de openbare GitHub-repo noemt de melder niet; de koppeling melder ↔ issue staat
 * alleen hier. Dient ook voor de limiet per gebruiker (src/lib/feedback.ts).
 */
export const feedback = app.table(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id),
    kind: feedbackKind("kind").notNull(),
    title: text("title").notNull(),
    /** Verstuurd via de knop in de app of via de API/MCP. */
    via: text("via").notNull(),
    /** pending (bezig), sent (issue staat er) of failed (GitHub weigerde). */
    status: text("status").notNull().default("pending"),
    issueNumber: integer("issue_number"),
    issueUrl: text("issue_url"),
    error: text("error"),
    /** Moment waarop het issue als opgelost (completed) is gesloten. */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** Mail aan de melder na het oplossen: sending, sent, failed (wordt opnieuw geprobeerd) of skipped. */
    resolvedMail: text("resolved_mail"),
    resolvedMailAttempts: integer("resolved_mail_attempts").notNull().default(0),
    resolvedMailError: text("resolved_mail_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("feedback_user_at_idx").on(t.userId, t.createdAt)],
);

/** Geüploade bestanden en afbeeldingen (R25). Het bestand zelf staat in Azure Blob Storage (lokaal: op schijf). */
export const files = app.table(
  "files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** De pagina waarop het bestand is geüpload; bepaalt wie het mag zien. */
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("files_page_idx").on(t.pageId)],
);

/**
 * Eerdere versies van de inhoud van een pagina (zoals de paginageschiedenis van Notion). Vlak voordat iemand een
 * pagina wijzigt, wordt de stand van dat moment bewaard, hoogstens eens per tien minuten per pagina. Zie
 * src/lib/versions.ts. Na 90 dagen opgeruimd.
 */
export const pageVersions = app.table(
  "page_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    /** Volledige Yjs-stand van de inhoud. */
    doc: bytea("doc").notNull(),
    title: text("title").notNull().default(""),
    /** Wie de pagina als laatste wijzigde vóór deze stand, en wanneer. */
    editedBy: uuid("edited_by").references(() => users.id),
    editedAt: timestamp("edited_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Bewaard omdat iemand een oudere versie terugzette (zodat dat ook weer terug kan). */
    reason: text("reason"),
  },
  (t) => [index("page_versions_page_idx").on(t.pageId, t.createdAt.desc()), index("page_versions_created_brin").using("brin", t.createdAt)],
);

/**
 * Urenregistratie (zoals de Time Tracking-kolom van Monday): een timer per item en persoon, of handmatig
 * ingevulde tijd. Lopend = nog geen eindtijd. Iedereen kan maar één timer tegelijk laten lopen.
 */
export const timeEntries = app.table(
  "time_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("time_entries_page_idx").on(t.pageId),
    index("time_entries_user_idx").on(t.userId, t.startedAt),
    index("time_entries_running_idx").on(t.userId).where(sql`${t.endedAt} IS NULL`),
  ],
);

/** Focus (pomodoro): afgeronde focussessies, alleen zichtbaar voor jezelf. Pomo's: 25 min = 1, 50 min = 2, eerder gestopt = 0. */
export const focusSessions = app.table(
  "focus_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull(),
    /** Focustijd zonder pauzes. */
    seconds: integer("seconds").notNull(),
    pomos: integer("pomos").notNull().default(0),
    /** "pomo" of "stopwatch". */
    mode: text("mode").notNull().default("pomo"),
    /** De taak of notitie waaraan je werkte. */
    pageId: uuid("page_id").references(() => pages.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("focus_sessions_user_idx").on(t.userId, t.startedAt)],
);

/** Instellingen van Homebase zelf, door beheerders aan te passen (zoals de startchecklist). */
export const appSettings = app.table("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Een pagina of item volgen (zoals "abonneren" in Monday): meldingen bij reacties en wijzigingen. */
export const pageFollows = app.table(
  "page_follows",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * "all" = alles (elke update en wijziging; bij een bord: op elk item). "none" = alleen bij een bord: geen meldingen
     * over dit bord, behalve als iemand je persoonlijk met @ noemt (4.5). Geen rij = alleen @ en toewijzingen.
     */
    level: text("level").notNull().default("all"),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.userId] }), index("page_follows_user_idx").on(t.userId)],
);

/** "Geen mails meer over dit bord" (R53): deze gebruiker krijgt geen deadlinemails over items van deze database. */
export const mailMutes = app.table(
  "mail_mutes",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    databaseId: uuid("database_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.databaseId] })],
);

/**
 * Persoonlijke herinneringen (R8): één motor voor to-do's, notities en items van borden. Een herinnering is van jou;
 * je collega's zien hem niet. `at` is lokale tijd ("2026-12-04T09:00", of alleen een dag: dan om 09:00).
 * Herhalen blijft een eigenschap van de taak zelf; schuift de deadline door, dan schuift de herinnering mee.
 */
export const reminders = app.table(
  "reminders",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    at: text("at").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.pageId] }), index("reminders_at_idx").on(t.at), index("reminders_page_idx").on(t.pageId)],
);

/**
 * Wat er al verstuurd is aan herinneringen en overzichtsmails, zodat niets twee keer komt. `key` is bijvoorbeeld
 * "rem:<rij>:<dag>", "remmail:<dag>" of "digest:<periode>". Na 60 dagen opgeruimd.
 */
export const sentLog = app.table(
  "sent_log",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] }), index("sent_log_at_brin").using("brin", t.at)],
);

/**
 * Gebruik meten (R4): per collega per dag één regel "was actief", via de app of via de API/MCP. Niet wat iemand deed
 * of bekeek; alleen dat. Voor het overzicht Gebruik op Beheer (alleen aantallen per week). Wordt na 400 dagen
 * opgeruimd. Zie src/lib/usage.ts.
 */
export const userActivityDays = app.table(
  "user_activity_days",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    via: text("via", { enum: ["app", "api"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day, t.via] }), index("user_activity_days_day_idx").on(t.day)],
);

/** Wie een pagina nu open heeft, voor de melding "Nikki is deze pagina ook aan het bewerken". */
export const pagePresence = app.table(
  "page_presence",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    editing: boolean("editing").notNull().default(false),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.pageId, t.userId] }), index("page_presence_page_seen_idx").on(t.pageId, t.seenAt)],
);

/** Imports uit Notion (blok 3). Het Notion-token wordt nooit opgeslagen; alleen de voortgang en het logboek. */
export const importJobs = app.table("import_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  status: text("status", { enum: ["bezig", "klaar", "mislukt"] }).notNull().default("bezig"),
  source: text("source").notNull(),
  targetSpaceId: uuid("target_space_id").notNull().references(() => spaces.id),
  rootPageId: uuid("root_page_id"),
  log: jsonb("log").$type<string[]>().notNull().default([]),
  stats: jsonb("stats").$type<Record<string, number>>().notNull().default({}),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/**
 * Activiteitenlog (4.6): elke wijziging aan een rij van een database of bord. Eén regel per veld: wie, welk veld (of
 * "title" voor de naam), van, naar en wanneer. Snel na elkaar hetzelfde veld aanpassen wordt één regel. `via` noemt
 * een automatisering of "terugzetten". Kolommen die je niet mag zien, blijven ook hier verborgen.
 */
export const itemActivity = app.table(
  "item_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    databaseId: uuid("database_id").notNull(),
    rowId: uuid("row_id").notNull(),
    actorId: uuid("actor_id"),
    /** created, updated, deleted, restored */
    kind: text("kind").notNull(),
    property: text("property"),
    before: jsonb("before"),
    after: jsonb("after"),
    via: text("via"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Besluit 13: regels van één bulkactie (bulk aanpassen, archiveren of verwijderen, plakken, een item met subitems)
     * delen dit kenmerk, zodat ze ook na herladen en via de API in één stap terug kunnen. Leeg = een losse wijziging.
     */
    batchId: uuid("batch_id"),
  },
  (t) => [
    index("item_activity_row_idx").on(t.rowId, t.at.desc()),
    index("item_activity_db_idx").on(t.databaseId, t.at.desc()),
    index("item_activity_batch_idx").on(t.batchId).where(sql`${t.batchId} IS NOT NULL`),
  ],
);

/**
 * Pushmeldingen op een apparaat (R23): één rij per browser of telefoon die toestemming gaf. De sleutels zijn die van
 * de browser zelf (openbaar en een gedeeld geheim per abonnement); verloopt een abonnement, dan ruimen we de rij op.
 */
export const pushSubscriptions = app.table(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** Korte omschrijving van het apparaat ("iPhone", "Chrome op Windows"), zodat je weet wat je uitzet. */
    device: text("device").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)],
);

export type User = typeof users.$inferSelect;
export type Space = typeof spaces.$inferSelect;
export type Page = typeof pages.$inferSelect;

/** Privékolommen staan bewust los van het gedeelde bordschema, de rijgegevens en de geschiedenis. */
export const personalColumns = app.table("personal_columns", {
  id: uuid("id").primaryKey().defaultRandom(),
  boardId: uuid("board_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("personal_column_name").on(t.userId, t.boardId, t.name)]);

export const personalCells = app.table("personal_cells", {
  columnId: uuid("column_id").notNull().references(() => personalColumns.id, { onDelete: "cascade" }),
  rowId: uuid("row_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  value: text("value").notNull(),
}, t => [primaryKey({ columns: [t.columnId, t.rowId] }), index("personal_cells_row_idx").on(t.rowId)]);

/** Andere plek voor hetzelfde item. Alleen groep en positie horen bij het doelbord. */
export const boardPlacements = app.table("board_placements", {
  boardId: uuid("board_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  rowId: uuid("row_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  groupId: text("group_id").notNull(),
  position: integer("position").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.boardId, t.rowId] }), index("board_placements_row_idx").on(t.rowId)]);

/** Eén opname voor meerdere aanvraagitems. De foto krijgt per item een eigen bestandsrecht. */
export const photoShots = app.table("photo_shots", {
  id: uuid("id").defaultRandom().primaryKey(),
  boardId: uuid("board_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  linkedAt: timestamp("linked_at", { withTimezone: true }),
  sourceUrl: text("source_url"),
}, t => [index("photo_shots_board_idx").on(t.boardId)]);

export const photoRequests = app.table("photo_requests", {
  shotId: uuid("shot_id").notNull().references(() => photoShots.id, { onDelete: "cascade" }),
  rowId: uuid("row_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
}, t => [primaryKey({ columns: [t.shotId, t.rowId] }), index("photo_requests_row_idx").on(t.rowId)]);

/** Beoordeling hoort bij die twee passages. Geen kopie van de brontekst bewaren. */
export const productReviews = app.table("product_reviews", {
  firstId: uuid("first_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  secondId: uuid("second_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  verdict: text("verdict").$type<"error" | "rounding" | "variant">().notNull(),
}, t => [primaryKey({ columns: [t.firstId, t.secondId, t.fingerprint] }), index("product_reviews_second_idx").on(t.secondId)]);
