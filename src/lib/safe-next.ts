/** Alleen een pad binnen Homebase als terugkeeradres na het inloggen (geen //host of https://…). */
export function safeNext(next: string | null | undefined): string | null {
  return typeof next === "string" && /^\/(?!\/)[^\s\\]*$/.test(next) && next.length < 2000 ? next : null;
}
