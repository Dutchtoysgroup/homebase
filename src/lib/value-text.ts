import { dayOf, describeFileValue, type DateValue, type PropValue, type Property } from "./db-model";

const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
export function longDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Een waarde als leesbare tekst (voor meldingen, mails en {kolom:…}). */
export function valueText(property: Property, value: PropValue | undefined, people: Record<string, string>): string {
  if (value === null || value === undefined || value === "") return "";
  switch (property.type) {
    case "select":
    case "status":
      return property.options?.find((o) => o.id === value)?.name ?? "";
    case "multiSelect":
      return ((value as string[]) ?? []).map((v) => property.options?.find((o) => o.id === v)?.name).filter(Boolean).join(", ");
    case "person":
      return ((value as string[]) ?? []).map((v) => people[v] ?? "Onbekend").join(", ");
    case "checkbox":
      return value === true ? "ja" : "nee";
    case "date": {
      const day = dayOf(value);
      if (!day) return "";
      const v = value as DateValue;
      return longDay(day) + (v.start.length === 16 ? ` ${v.start.slice(11)}` : "");
    }
    case "files":
      return ((value as string[]) ?? []).map((v) => (describeFileValue(v).kind === "upload" ? describeFileValue(v).name : v)).join(", ");
    default:
      return Array.isArray(value) ? value.join(", ") : String(value);
  }
}
