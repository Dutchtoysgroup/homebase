import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DB_TEMPLATE_LABELS } from "@/lib/db-templates";
import { t } from "@/lib/teksten";

/** Enkelvoud en meervoud (PB-22): nooit "1 items" of "item(s)". */
describe("enkelvoud en meervoud", () => {
  it("kiest het woord dat bij het aantal past", () => {
    expect(t("archief.items", { n: 1 })).toBe("1 item");
    expect(t("archief.items", { n: 0 })).toBe("0 items");
    expect(t("werkblok.aantalBorden", { n: 1 })).toBe("1 bord");
    expect(t("werkblok.aantalBorden", { n: 3 })).toBe("3 borden");
    expect(t("verbinding.wachtend", { n: 1 })).toBe("Geen verbinding – 1 wijziging bewaard. Die gaat mee zodra je weer verbonden bent.");
    expect(t("teamOverzicht.nietGeteld", { n: 2 })).toBe("En nog 2 borden die hier niet worden meegeteld.");
    expect(t("bulk.aangepast", { n: 1, wat: "Status" })).toBe("Status aangepast bij 1 item");
  });

  it("heeft nergens meer een meervoud tussen haakjes", () => {
    const teksten = readFileSync("src/lib/teksten.ts", "utf8");
    expect(teksten.match(/[a-z]\((s|en|n|'s)\)/g)).toBeNull();
  });

  it("een nieuw to-do-bord heet To-do", () => {
    expect(DB_TEMPLATE_LABELS.todo).toBe("To-do");
  });
});
