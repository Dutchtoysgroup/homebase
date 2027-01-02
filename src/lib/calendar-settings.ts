import { z } from "zod";
import { COLOR_BY, LABEL_BY } from "./calendar-block";
import { calendarSourceSchema, type CalendarSource } from "./db-validation";

/** Instellingen van het kalenderblok lezen. Los van het rekenwerk, zodat een bord de validators niet hoeft te laden. */
export const calendarSettingsSchema = z.object({
  sources: z.array(calendarSourceSchema).max(10),
  colorBy: z.enum(COLOR_BY),
  label: z.enum(LABEL_BY),
  range: z.enum(["month", "week"]),
  weekends: z.boolean(),
  times: z.boolean().optional(),
  hideNames: z.boolean().optional(),
  lowest: z.boolean().optional(),
});
export type CalendarSettings = z.infer<typeof calendarSettingsSchema>;

/** De bronnen uit het blok (als tekst opgeslagen); kapotte of onbekende invoer wordt een lege lijst. */
export function parseSources(text: string): CalendarSource[] {
  try {
    const parsed = z.array(z.unknown()).max(10).parse(JSON.parse(text || "[]"));
    return parsed.flatMap((s) => {
      const r = calendarSourceSchema.safeParse(s);
      return r.success ? [r.data] : [];
    });
  } catch {
    return [];
  }
}
