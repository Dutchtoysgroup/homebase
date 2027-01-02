// Standard Auth.js sign-in endpoint with its own CSRF check.
// The form still leads to the ordinary login page if scripts are disabled.
const form = document.querySelector("form")!;
const button = form.querySelector("button")!;

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/auth/csrf", { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("CSRF");
    const { csrfToken } = await response.json();
    if (typeof csrfToken !== "string" || !csrfToken) throw new Error("CSRF");
    const post = document.createElement("form");
    post.method = "post";
    post.action = "/api/auth/signin/microsoft-entra-id";
    for (const [name, value] of Object.entries({ csrfToken, callbackUrl: "/blood" })) {
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = name;
      field.value = value;
      post.append(field);
    }
    document.body.append(post);
    post.submit();
  } catch {
    location.assign("/login?next=/blood");
  }
});

window.addEventListener("pageshow", () => {
  button.disabled = false;
  button.removeAttribute("aria-busy");
});
export {};
