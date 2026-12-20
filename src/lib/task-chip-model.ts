/** Het maximum geldt per verzoek, ook voor notities met meer actiepunten. */
export const MAX_TASK_CHIPS = 200;

export type TaskChipInfo =
  | { id: string; missing: true }
  | {
      id: string;
      missing?: false;
      title: string;
      done: boolean;
      status: { name: string; color: string; group: string } | null;
      due: string | null;
      database: { id: string; title: string };
      editable: boolean;
    };
