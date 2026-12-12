import { requireUser } from "@/lib/session";
import { getFocus, idleFocus, listFocusRecords } from "@/lib/focus";
import { FocusApp } from "@/components/focus/FocusApp";

export const metadata = { title: "Focus" };

/** Focus (pomodoro, zoals in TickTick): timer, overzicht en focusrecords. Alleen jij ziet dit. */
export default async function FocusPage() {
  const user = await requireUser();
  const [focus, records] = await Promise.all([idleFocus(user).then((idle) => idle ?? getFocus(user)), listFocusRecords(user)]);
  return <FocusApp initial={focus} initialRecords={records} />;
}
