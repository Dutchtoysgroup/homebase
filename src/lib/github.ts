import "server-only";

/**
 * Issues aanmaken in de GitHub-repo van Homebase, met een sleutel die alleen issues mag schrijven
 * (GITHUB_FEEDBACK_TOKEN). Zie docs/azure-setup.md, "Feedbackknop".
 */

export interface GitHubConfig {
  token: string;
  repo: string;
  /** Standaard https://api.github.com; anders voor GitHub Enterprise of een lokale nep-GitHub bij het testen. */
  api: string;
}

const DEFAULT_REPO = "Dutchtoysgroup/homebase";

/** De koppeling, of null als er (nog) geen sleutel is. */
export function feedbackConfig(env: NodeJS.ProcessEnv = process.env): GitHubConfig | null {
  const token = env.GITHUB_FEEDBACK_TOKEN?.trim();
  const repo = env.GITHUB_FEEDBACK_REPO?.trim() || DEFAULT_REPO;
  const api = (env.GITHUB_API_URL?.trim() || "https://api.github.com").replace(/\/+$/, "");
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return null;
  return { token, repo, api };
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function gh(cfg: GitHubConfig, path: string, init: { method?: string; body?: unknown } = {}) {
  return fetch(`${cfg.api}/repos/${cfg.repo}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "homebase-feedback",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
}

/** Labels die in dit proces al bestaan; alleen de eerste keer vragen we het GitHub. */
const knownLabels = new Set<string>();

export interface LabelSpec {
  name: string;
  color: string;
  description: string;
}

/** Maakt een label aan als hij er nog niet is. Mislukt dat, dan gaat het issue zonder door (zie createIssue). */
async function ensureLabel(cfg: GitHubConfig, label: LabelSpec): Promise<void> {
  const key = `${cfg.repo}#${label.name}`;
  if (knownLabels.has(key)) return;
  const found = await gh(cfg, `/labels/${encodeURIComponent(label.name)}`);
  if (found.ok) {
    knownLabels.add(key);
    return;
  }
  if (found.status !== 404) return;
  const made = await gh(cfg, "/labels", { method: "POST", body: label });
  // 422: intussen door iemand anders aangemaakt.
  if (made.ok || made.status === 422) knownLabels.add(key);
}

/** Alleen voor tests. */
export function forgetLabels() {
  knownLabels.clear();
}

export async function createIssue(cfg: GitHubConfig, issue: { title: string; body: string; labels: LabelSpec[] }): Promise<{ number: number; url: string }> {
  await Promise.all(issue.labels.map((l) => ensureLabel(cfg, l).catch(() => {})));
  const post = (labels: string[]) => gh(cfg, "/issues", { method: "POST", body: { title: issue.title, body: issue.body, ...(labels.length ? { labels } : {}) } });
  let res = await post(issue.labels.map((l) => l.name));
  // Labels die niet mogen of niet bestaan: liever een issue zonder label dan geen issue.
  if (res.status === 422 && issue.labels.length) res = await post([]);
  if (!res.ok) {
    const detail = await res.json().then((j: { message?: string }) => j.message ?? "", () => "");
    throw new GitHubError(`GitHub gaf status ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
  }
  const data = (await res.json()) as { number: number; html_url: string };
  return { number: data.number, url: data.html_url };
}
