"use client";

import { useLab } from "@/components/Labs";
import { t } from "@/lib/teksten";

/** Hoe het scherm Notities heet voor wie er nu kijkt (Labs-flag `alleen-notities`), midden in een zin of in een link. */
export function NotitiesNaam() {
  return <>{t(useLab("alleen-notities") ? "notities.naam" : "notities.titel")}</>;
}

/** Waar je to-do's staan: Mijn werk, of zonder de flag Notities & taken. */
export function TodoPlek() {
  return <>{t(useLab("alleen-notities") ? "notities2.mijnWerk" : "notities.titel")}</>;
}
