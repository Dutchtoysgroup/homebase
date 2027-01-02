import { latestDesktopRelease } from "@/lib/desktop";
import { t } from "@/lib/teksten";
import { DownloadButtons } from "./DownloadButtons";

export const metadata = { title: t("download.titel") };
export const revalidate = 600;

export default async function DownloadPage() {
  const release = await latestDesktopRelease();
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>{t("download.kop")}</h1>
        <p className="muted">{t("download.intro")}</p>
      </header>
      <DownloadButtons release={release} />
    </article>
  );
}
