import React from "react";
// Builds the sign-in page as one fixed document: the same look as src/app/login/page.tsx, without the framework.
// It reads the colours, buttons and logo from the app itself, so both pages stay identical.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build, transform } from "esbuild";
import { renderToStaticMarkup } from "react-dom/server";
import { HomebaseMark } from "../src/components/Logo";
import { MicrosoftLogo } from "../src/components/MicrosoftLogo";
import { CHROME_COLORS } from "../src/lib/theme";
import { t } from "../src/lib/teksten";

const integrity = (data: string | Buffer) => "sha256-" + createHash("sha256").update(data).digest("base64");
const font = (name: string) => "/fonts/" + name + ".woff2?v=" + createHash("sha256").update(readFileSync("public/fonts/" + name + ".woff2")).digest("hex").slice(0, 12);
const inter = font("inter-latin");
const changa = font("changa-one-latin");

// The same names, files and fallback measurements that next/font uses for the workspace.
const css = `
@font-face { font-family: Inter; font-weight: 100 900; font-display: swap; src: url("${inter}") format("woff2"); }
@font-face { font-family: "Changa One"; font-display: swap; src: url("${changa}") format("woff2"); }
@font-face { font-family: "Inter Fallback"; src: local(Arial); ascent-override: 90.44%; descent-override: 22.52%; line-gap-override: 0%; size-adjust: 107.12%; }
@font-face { font-family: "Changa One Fallback"; src: local(Arial); ascent-override: 86.8%; descent-override: 17.71%; line-gap-override: 0%; size-adjust: 101.61%; }
:root { --font-inter: Inter, "Inter Fallback"; --font-changa: "Changa One", "Changa One Fallback"; }
${readFileSync("src/app/base.css", "utf8")}
.auth-card > p { margin: 4px 0 0; }
.auth-card .btn { width: 100%; }
`;
const style = (await transform(css, { loader: "css", minify: true })).code.trim();
const script = (await build({
  entryPoints: ["src/app/login/licht/login.ts"],
  bundle: true, minify: true, platform: "browser", target: "es2022", write: false,
})).outputFiles[0].text.trim();
if (/<\/script/i.test(script) || /<\/style/i.test(style)) throw new Error("Invalid inline asset");

const html = "<!doctype html>" + renderToStaticMarkup(
  <html lang="nl" data-uiterlijk="">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="theme-color" content={CHROME_COLORS.light} media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content={CHROME_COLORS.dark} media="(prefers-color-scheme: dark)" />
      <title>{t("login.titel") + " · Homebase"}</title>
      <meta name="description" content="Werkplek voor plannen, notuleren en ideeën uitwerken bij EXIT Toys" />
      <link rel="manifest" href="/manifest.webmanifest" />
      <link rel="icon" href="/icon.svg" sizes="any" type="image/svg+xml" />
      <link rel="apple-touch-icon" href="/apple-icon.png" sizes="180x180" type="image/png" />
      <link rel="preload" href={inter} as="font" type="font/woff2" crossOrigin="" />
      <link rel="preload" href={changa} as="font" type="font/woff2" crossOrigin="" />
      <style dangerouslySetInnerHTML={{ __html: style }} />
    </head>
    <body>
      <main className="center">
        <div className="auth-card">
          <div className="login-brand">
            <HomebaseMark size={72} animated />
            <div>
              <h1>Homebase</h1>
              <div className="muted">{t("login.van")}</div>
            </div>
          </div>
          <p className="muted">{t("login.uitleg")} {t("login.metMicrosoft")}</p>
          {/* Without JavaScript the button opens the ordinary sign-in page. */}
          <form action="/login" method="get">
            <input type="hidden" name="gewoon" value="1" />
            <input type="hidden" name="next" value="/" />
            <button type="submit" className="btn primary"><MicrosoftLogo />{t("login.microsoft")}</button>
          </form>
          <div className="payoff">GO PLAY!</div>
        </div>
      </main>
      <script dangerouslySetInnerHTML={{ __html: script }} />
    </body>
  </html>
);
mkdirSync("src/app/login/licht", { recursive: true });
writeFileSync("src/app/login/licht/login.generated.json", JSON.stringify({ html, script: integrity(script), style: integrity(style) }));
