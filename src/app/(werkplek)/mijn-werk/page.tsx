import { myTasks } from "@/lib/databases";
import { localParts } from "@/lib/automation-model";
import { unreadCountCached } from "@/lib/notifications";
import { getSidebar } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { MyWork } from "./MyWork";

export const metadata = { title: "Mijn werk" };

/**
 * Mijn werk (R17, R38): je startplek. Je to-do's en de items en subitems waar jij bij staat, over alle borden, per
 * periode. Afvinken werkt voor beide hetzelfde; een item open je rechts in het paneel.
 */
export default async function MyWorkPage() {
  const user = await requireUser();
  const [tasks, unread, sidebar] = await Promise.all([
    myTasks(user),
    unreadCountCached(user),
    getSidebar(user),
  ]);
  const firstTeam = sidebar.teamSpaces[0];
  const teamHref = firstTeam ? `/ruimte/${firstTeam.space.id}` : "/overzicht";
  return <MyWork initial={tasks} today={localParts(new Date()).day} unread={unread} firstName={user.name.split(" ")[0]} teamHref={teamHref} />;
}
