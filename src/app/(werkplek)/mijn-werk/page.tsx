import { cookies } from "next/headers";
import { listSnapshot } from "@/lib/list-snapshot";
import { MY_WORK_OPEN_COOKIE, parseMyWorkOpen } from "@/lib/ui-prefs";
import { myWorkOverview } from "@/lib/databases";
import { pendingReturn } from "@/lib/return-summary";
import { getDayPlan } from "@/lib/day-plan";
import { localParts } from "@/lib/automation-model";
import { unreadCountCached } from "@/lib/notifications";
import { getSidebar, recentPages } from "@/lib/access";
import { myRecentUpdates } from "@/lib/work";
import { requireUser } from "@/lib/session";
import { rondleidingVoor } from "@/lib/nieuw-account";
import { teamKeuze } from "@/lib/team-verzoek";
import { MyWork } from "./MyWork";
import { MyWorkSide } from "./Side";

export const metadata = { title: "Mijn werk" };

/**
 * Mijn werk (R17, R38, V4): het enige startscherm. Links je to-do's en de items en subitems waar jij bij staat, over
 * alle borden, per periode, en wat je vandaag en de afgelopen 14 dagen afrondde (#55); rechts updates op jouw werk, recent, favorieten en je teams (wat eerst op Overzicht stond).
 */
export default async function MyWorkPage() {
  const user = await requireUser();
  const now = new Date();
  const local = localParts(now);
  const navigation = getSidebar(user);
  const [{ tasks, finished }, plan, unread, sidebar, recent, updates, departure, jar, rondleiding] = await Promise.all([
    myWorkOverview(user),
    getDayPlan(user),
    unreadCountCached(user),
    navigation,
    navigation.then((data) => recentPages(data, 6)),
    myRecentUpdates(user, 6).catch(() => []),
    pendingReturn(user),
    cookies(),
    rondleidingVoor(user).catch(() => null),
  ]);
  // Nog geen team: kiezen kan op één plek, in de rondleiding of anders in de zijkolom bij Teams.
  const keuze = sidebar.teamSpaces.length ? null : await teamKeuze(user).catch(() => null);
  const inRondleiding = Boolean(rondleiding && !rondleiding.klaar.includes("bord"));
  const firstTeam = sidebar.teamSpaces[0];
  const teamHref = firstTeam ? `/ruimte/${firstTeam.space.id}` : "/borden";
  return (
    <MyWork
      initial={listSnapshot(tasks)}
      departure={departure}
      initialFinished={listSnapshot(finished ?? [])}
      initialPlan={plan}
      today={local.day}
      hour={Number(local.time.slice(0, 2))}
      unread={unread}
      firstName={user.name.split(" ")[0]}
      teamHref={teamHref}
      rondleiding={rondleiding}
      teamKeuze={inRondleiding ? keuze : null}
      initialOpen={parseMyWorkOpen(jar.get(MY_WORK_OPEN_COOKIE)?.value)}
      side={<MyWorkSide sidebar={sidebar} recent={recent} updates={updates} now={now} keuze={inRondleiding ? null : keuze} beheerder={user.isAdmin} />}
    />
  );
}
