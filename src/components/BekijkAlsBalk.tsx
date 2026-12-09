import { Eye } from "lucide-react";
import { stopViewAsAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { t } from "@/lib/teksten";

/** Balk bovenin zolang een beheerder als een testgebruiker kijkt (src/lib/test-users.ts). */
export function BekijkAlsBalk({ naam }: { naam: string }) {
  return (
    <div className="banner admin bekijk-als" role="status">
      <Eye aria-hidden />
      <p className="grow">
        <strong>{t("bekijkAls.balk", { naam })}</strong> <span className="muted">{t("bekijkAls.uitleg")}</span>
      </p>
      <form action={stopViewAsAction}>
        <SubmitButton className="btn small primary">{t("bekijkAls.terug")}</SubmitButton>
      </form>
    </div>
  );
}
