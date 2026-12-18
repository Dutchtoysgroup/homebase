import ProductChecker from "@/components/ProductChecker";
import { requireUser } from "@/lib/session";
import { t } from "@/lib/teksten";

export const metadata = { title: t("product.titel") };

export default async function ProductCheckPage() {
  await requireUser();
  return <article className="page page-plain mb-tool">
    <header className="page-head"><h1>{t("product.titel")}</h1></header>
    <ProductChecker />
  </article>;
}
