// Starts the standard Auth.js sign-in, with its own CSRF check. If anything fails, the ordinary page takes over.
import { safeNext } from "@/lib/safe-next";

const form = document.querySelector("form")!;
const button = form.querySelector("button")!;
const next = safeNext(new URLSearchParams(location.search).get("next")) ?? "/";
(form.elements.namedItem("next") as HTMLInputElement).value = next;
let busy = false;

function setBusy(on: boolean) {
  busy = on;
  button.classList.toggle("is-pending", on);
  button.toggleAttribute("aria-busy", on);
  if (on) button.setAttribute("aria-busy", "true");
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  setBusy(true);
  try {
    const response = await fetch("/api/auth/csrf", { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const { csrfToken } = response.ok ? await response.json() : {};
    if (typeof csrfToken !== "string" || !csrfToken) throw new Error("CSRF");
    const post = document.createElement("form");
    post.method = "post";
    post.action = "/api/auth/signin/microsoft-entra-id";
    for (const [name, value] of Object.entries({ csrfToken, callbackUrl: next })) {
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = name;
      field.value = value;
      post.append(field);
    }
    document.body.append(post);
    post.submit();
  } catch {
    location.assign("/login?gewoon=1&next=" + encodeURIComponent(next));
  }
});

// Back from Microsoft: the button works again.
window.addEventListener("pageshow", () => setBusy(false));
