import { myTasks } from "@/lib/databases";
import { localParts } from "@/lib/automation-model";
import { unreadCount } from "@/lib/notifications";
import { requireUser } from "@/lib/session";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { spaceMembers, spaces } from "@/db/schema";
import { MyWork } from "./MyWork";

export const metadata = { title: "Mijn werk" };

/**
 * Mijn werk (R17, R38): je startplek. Je to-do's en de items en subitems waar jij bij staat, over alle borden, per
 * periode. Afvinken werkt voor beide hetzelfde; een item open je rechts in het paneel.
 */
export default async function MyWorkPage() {
  const user = await requireUser();
  const [tasks, unread, team] = await Promise.all([
    myTasks(user),
    unreadCount(user),
    // Leeg scherm (R33): de knop gaat naar je (eerste) teamruimte, anders naar het Overzicht met alle ruimtes.
    db
      .select({ id: spaces.id })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
      .where(and(eq(spaceMembers.userId, user.id), eq(spaces.kind, "team")))
      .orderBy(asc(spaces.name))
      .limit(1),
  ]);
  const teamHref = team[0] ? `/ruimte/${team[0].id}` : "/overzicht";
  return <MyWork initial={tasks} today={localParts(new Date()).day} unread={unread} firstName={user.name.split(" ")[0]} teamHref={teamHref} />;
}
