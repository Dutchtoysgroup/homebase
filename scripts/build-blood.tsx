import React from "react";
// Render the fixed chrome once per build. Only the authenticated workspace
// boots Next.js. The browser never needs React or the Homebase dictionary twice.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { build, transform } from "esbuild";
import { renderToStaticMarkup } from "react-dom/server";
import { ArrowUpRight, ChevronDown, Minus, Plus, RotateCw } from "lucide-react";
import { MicrosoftLogo } from "../src/components/MicrosoftLogo";
import { bloodMenu, loadBlood } from "../src/lib/blood";
import { t } from "../src/lib/teksten";

const integrity = (data: string | Buffer) => "sha256-" + createHash("sha256").update(data).digest("base64");
const wasm = readFileSync("public/blood/homebase.wasm");
const hash = integrity(wasm);
const { paths } = await loadBlood(new Uint8Array(wasm).buffer);
const source = "/blood/homebase.wasm?v=" + encodeURIComponent(hash.slice(7, 23));

function Login({ microsoft }: { microsoft: boolean }) {
  return (
    <main className="signin">
      <section>
        <div className="mark" aria-hidden />
        <h1>{t("blood.naam")} <span className="badge">{t("blood.beta")}</span></h1>
        <p>{t("blood.login")}</p>
        <form action="/login" method="get">
          <input type="hidden" name="next" value="/blood" />
          <button type="submit" className="btn">
            {microsoft ? <><MicrosoftLogo />{t("login.microsoft")}</> : t("blood.aanmelden")}
          </button>
        </form>
        <a className="normal" href="/">{t("blood.standaard")} <ArrowUpRight size={16} aria-hidden /></a>
      </section>
    </main>
  );
}

function Toolbar() {
  return (
    <div className="shell">
      <header className="bar">
        <div className="brand"><div className="mark" aria-hidden />
          <span>{t("blood.naam")}</span><span className="badge">{t("blood.beta")}</span>
        </div>
        <label className="menu">
          <select aria-label={t("blood.ga")} defaultValue="0" disabled>
            <option value="-1" disabled>{t("blood.ga")}</option>
            {bloodMenu.map((key, i) => <option value={i} key={key}>{t(key)}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden />
        </label>
        <div className="actions">
          <button id="refresh" title={t("blood.herlaad")} aria-label={t("blood.herlaad")}><RotateCw /></button>
          <div className="zoom" role="group" aria-label={t("blood.zoom")}>
            <button id="out" disabled aria-label={t("blood.kleiner")}><Minus /></button>
            <button id="reset" disabled title={t("blood.normaal")} aria-label={t("blood.normaal")}>100%</button>
            <button id="in" disabled aria-label={t("blood.groter")}><Plus /></button>
          </div>
          <button id="standard" title={t("blood.standaard")} aria-label={t("blood.standaard")}><ArrowUpRight /></button>
        </div>
      </header>
      <aside hidden role="status">
        {t("blood.konNietLaden")} <button id="retry">{t("verbinding.opnieuw")}</button>
      </aside>
      <div className="viewport">
        <iframe title={t("blood.werkplek")} src={paths[0]} />
      </div>
    </div>
  );
}

async function documentFor(mode: "app" | "microsoft" | "login") {
  const app = mode === "app";
  const css = ["base", app ? "toolbar" : "login"].map(file =>
    readFileSync("src/app/blood/" + file + ".css", "utf8")).join("\n");
  const style = (await transform(css, { loader: "css", minify: true })).code.trim();
  const script = mode === "login" ? "" : (await build({
    entryPoints: ["src/app/blood/" + (app ? "toolbar" : "login") + ".ts"],
    bundle: true, minify: true, platform: "browser", target: "es2022", write: false,
  })).outputFiles[0].text.trim();
  if (/<\/script/i.test(script) || /<\/style/i.test(style)) throw new Error("Invalid inline asset");
  const markup = renderToStaticMarkup(
    <html lang="nl" data-thema="systeem">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="description" content={t("blood.uitleg")} />
        <meta name="theme-color" content="#b91332" />
        <title>{t("blood.naam")}</title>
        <link rel="icon" href="/blood/icon-32.png" />
        <link rel="apple-touch-icon" href="/blood/icon-180.png" />
        <link rel="manifest" href="/blood/app.webmanifest" />
        {app && <link rel="preload" href={source} as="fetch" crossOrigin="anonymous" integrity={hash} />}
        <style dangerouslySetInnerHTML={{ __html: style }} />
      </head>
      <body>
        {app ? <Toolbar /> : <Login microsoft={mode === "microsoft"} />}
        {script && <script dangerouslySetInnerHTML={{ __html: script }} />}
      </body>
    </html>
  );
  return { html: "<!doctype html>" + markup, scriptHash: integrity(script), styleHash: integrity(style) };
}

const documents = { app: await documentFor("app"), microsoft: await documentFor("microsoft"), login: await documentFor("login") };
writeFileSync("src/app/blood/ui.generated.json", JSON.stringify(documents));
