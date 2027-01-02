import { loadBlood } from "../../lib/blood";

const frame = document.querySelector("iframe")!;
const menu = document.querySelector("select")!;
const error = document.querySelector("aside")!;
const wasm = document.querySelector<HTMLLinkElement>('link[as="fetch"]')!;
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
let core: Awaited<ReturnType<typeof loadBlood>> | undefined;
let zoom = 1;

function child() {
  try {
    const target = frame.contentWindow;
    if (target && target.location.origin === location.origin) return target;
  } catch { /* No access to other origins. */ }
}

function sync() {
  const url = child()?.location;
  if (!url) return;
  if (url.pathname === "/login") {
    const params = new URLSearchParams(url.search);
    if (params.has("fout") || params.has("error")) {
      params.set("next", "/blood");
      location.replace("/login?" + params);
    } else location.replace("/blood");
    return;
  }
  if (core) menu.value = String(core.paths.indexOf(url.pathname));
}

// The workspace can navigate without loading a new document. WebKit versions
// without consistent Navigation API events also update the document title.
let disconnect = () => {};
function observe() {
  disconnect();
  const target = child();
  if (!target?.document.head) return;
  sync();
  const navigation = (target as Window & { navigation?: EventTarget }).navigation;
  const observer = new MutationObserver(sync);
  observer.observe(target.document.head, { childList: true, subtree: true, characterData: true });
  navigation?.addEventListener("currententrychange", sync);
  target.addEventListener("popstate", sync);
  disconnect = () => {
    observer.disconnect();
    navigation?.removeEventListener("currententrychange", sync);
    target.removeEventListener("popstate", sync);
  };
}
frame.addEventListener("load", observe);
observe();

function resize(step: -1 | 0 | 1) {
  if (!core) return;
  zoom = core.zoom(zoom, step);
  frame.style.width = frame.style.height = 100 / zoom + "%";
  frame.style.transform = "scale(" + zoom + ")";
  button("out").disabled = zoom <= .5;
  button("in").disabled = zoom >= 2;
  button("reset").textContent = Math.round(zoom * 100) + "%";
}

menu.onchange = () => {
  const path = core?.paths[Number(menu.value)];
  const target = child();
  if (!path) return;
  // Early clicks and older releases without the router bridge still work.
  if (!target || target.dispatchEvent(new CustomEvent("homebase:blood-go", { detail: path, cancelable: true }))) {
    frame.src = path;
  }
};
button("refresh").onclick = () => {
  const target = child();
  if (target) target.location.reload();
  else frame.src = frame.src;
};
button("standard").onclick = () => location.assign(child()?.location.href ?? "/");
button("out").onclick = () => resize(-1);
button("reset").onclick = () => resize(0);
button("in").onclick = () => resize(1);

async function start() {
  error.hidden = true;
  try {
    const response = await fetch(wasm.href, { integrity: wasm.integrity, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Missing Blood module");
    core = await loadBlood(await response.arrayBuffer());
    menu.disabled = false;
    button("reset").disabled = false;
    resize(0);
    sync();
  } catch {
    // The full workspace and the button to open the standard site remain usable.
    error.hidden = false;
  }
}
button("retry").onclick = () => void start();
void start();
