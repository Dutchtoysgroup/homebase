import "server-only";

/**
 * Homebase Blood (macOS: desktop-blood/, Windows: blood-beta/windows/): welke versie de nieuwste is en waar je hem downloadt.
 * De bron is de nieuwste GitHub Release van Dutchtoysgroup/homebase (openbaar), tien minuten gecachet. Zo meldt de
 * web-app pas een nieuwe versie als die echt te downloaden is, en niet al zodra de web-app is uitgerold.
 */
export const RELEASES = "https://github.com/Dutchtoysgroup/homebase/releases";
export const DOWNLOADS = {
  mac: `${RELEASES}/latest/download/Homebase-Blood-macOS-arm64.dmg`,
  windows: `${RELEASES}/latest/download/Homebase-Blood-Windows-x64-Setup.exe`,
} as const;

export interface DesktopRelease {
  version: string | null;
  publishedAt: string | null;
  notesUrl: string;
  downloads: typeof DOWNLOADS;
  available: { mac: boolean; windows: boolean };
  /** De laatste (hooguit honderd) uitgebrachte versies, nieuwste eerst. Voor de instelling "eens per tien updates". */
  versions: string[];
}

export async function latestDesktopRelease(): Promise<DesktopRelease> {
  const empty: DesktopRelease = { version: null, publishedAt: null, notesUrl: RELEASES, downloads: DOWNLOADS, available: { mac: false, windows: false }, versions: [] };
  try {
    const res = await fetch("https://api.github.com/repos/Dutchtoysgroup/homebase/releases/latest", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "homebase" },
      next: { revalidate: 600 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return empty;
    const r = (await res.json()) as { tag_name?: string; published_at?: string; html_url?: string; assets?: { name: string }[] };
    const names = new Set((r.assets ?? []).map((a) => a.name));
    return {
      version: r.tag_name?.replace(/^v/, "") ?? null,
      publishedAt: r.published_at ?? null,
      notesUrl: r.html_url ?? RELEASES,
      downloads: DOWNLOADS,
      available: { mac: names.has("Homebase-Blood-macOS-arm64.dmg"), windows: names.has("Homebase-Blood-Windows-x64-Setup.exe") },
      versions: await releaseVersions(),
    };
  } catch {
    return empty;
  }
}

/** Versies van de laatste honderd gepubliceerde releases (geen concepten of voorversies). Leeg als GitHub niet antwoordt. */
async function releaseVersions(): Promise<string[]> {
  try {
    const res = await fetch("https://api.github.com/repos/Dutchtoysgroup/homebase/releases?per_page=100", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "homebase" },
      next: { revalidate: 600 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const list = (await res.json()) as { tag_name?: string; draft?: boolean; prerelease?: boolean }[];
    return list.filter((r) => !r.draft && !r.prerelease && r.tag_name).map((r) => r.tag_name!.replace(/^v/, ""));
  } catch {
    return [];
  }
}
