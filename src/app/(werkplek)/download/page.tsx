import { latestDesktopRelease } from "@/lib/desktop";
import { DownloadButtons } from "./DownloadButtons";

export const metadata = { title: "App downloaden" };
export const revalidate = 600;

export default async function DownloadPage() {
  const release = await latestDesktopRelease();
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>Homebase als app</h1>
        <p className="muted">
          Homebase in een eigen venster, met een eigen icoon in je Dock of taakbalk. Je werkt in dezelfde Homebase als in de browser;
          de app werkt zichzelf bij.
        </p>
      </header>
      <DownloadButtons release={release} />
    </article>
  );
}
