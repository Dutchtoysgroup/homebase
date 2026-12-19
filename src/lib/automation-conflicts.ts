import type { AutomationInput } from "./automation-model";
import { schemaForLevel, type DbSchema } from "./db-model";
import { t } from "./teksten";

type Rule = AutomationInput & { id?: string };

// Twee stappen vormen een lus als elk de ander weer kan starten. Andere voorwaarden
// blijven afhankelijk van het echte item, dus dit is een waarschuwing en geen blokkade.
export function statusConflicts(schema: DbSchema, draft: Rule, others: Rule[]) {
  const sub = draft.level === "subitem";
  const fields = schemaForLevel(schema, sub).properties;
  const steps = (rule: Rule) => {
    const trigger = rule.trigger;
    if (!rule.enabled || (rule.level === "subitem") !== sub || trigger.type !== "columnChanged") return [];
    const column = fields.find(f => f.type === "status" && f.id === trigger.column);
    if (!column) return [];
    return rule.actions.flatMap((action, index) => {
      if (action.type !== "setValue" || action.on || action.column !== column.id) return [];
      const value = column.options?.find(o => o.id === action.value);
      if (!value) return [];
      return [{ rule, column, trigger, value, step: index + 1 }];
    });
  };
  type Step = ReturnType<typeof steps>[number];
  const accepts = ({ rule, trigger, value }: Step, incoming: string) =>
    (trigger.from == null || trigger.from === value.id) && (trigger.to == null || trigger.to === incoming) &&
    rule.conditions.every(c => c.on || c.property !== trigger.column ||
      (c.op === "is" ? c.value === incoming : c.op === "isNot" ? c.value !== incoming : c.op !== "isEmpty"));
  const describe = ({ rule, value, step }: Step, from: Step) => ({
    id: rule.id, name: rule.name.trim() || t("botsing.regel"), step, from: from.value.name, to: value.name,
  });
  const targets = others.filter(r => !draft.id || r.id !== draft.id).flatMap(steps);
  return steps(draft).flatMap(a => targets.flatMap(b => {
    if (a.column.id !== b.column.id || a.value.id === b.value.id || !accepts(a, b.value.id) || !accepts(b, a.value.id)) return [];
    return [{ column: a.column.name, first: describe(a, b), second: describe(b, a) }];
  }));
}
