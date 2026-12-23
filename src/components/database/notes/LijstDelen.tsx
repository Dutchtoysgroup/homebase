"use client";

import { useState, type ComponentProps } from "react";
import { ChevronLeft, Share2 } from "lucide-react";
import { LabsLabel, LabsRegel } from "@/components/Labs";
import { SharePanel } from "@/components/ShareMenu";
import type { GedeeldeLijst } from "@/lib/lijst-delen";
import { t } from "@/lib/teksten";
import { Popover } from "../Popover";
import { ListMenu } from "../notes-parts";

/** Een hele lijst delen (Labs-flag lijsten-delen; docs/ux-voorstel-lijsten-delen.md): wat je ervan ziet op Notities. */

const Deelvenster = ({ lijst, onChange }: { lijst: { id: string; name: string }; onChange: () => void }) => (
  <>
    <LabsRegel flag="lijsten-delen" />
    <SharePanel key={lijst.id} pageId={lijst.id} lijst={lijst.name || t("item.naamloos")} intro={t("lijstDelen.uitleg")} empty={t("lijstDelen.niemand")} onChange={onChange} />
  </>
);

/** Het menu van een lijst, met Lijst delen erin: hetzelfde venster wisselt naar delen, en terug. */
export function LijstMenu({ delen, ...menu }: Omit<ComponentProps<typeof ListMenu>, "onDelen"> & { delen: (() => void) | null }) {
  const [open, setOpen] = useState(false);
  if (!open || !delen) return <ListMenu {...menu} onDelen={delen ? () => setOpen(true) : undefined} />;
  return (
    <div className="lijst-delen">
      <div className="lijst-delen-kop">
        <button type="button" className="btn ghost small" autoFocus onClick={() => setOpen(false)}>
          <ChevronLeft aria-hidden /> <span>{menu.option.name || t("item.naamloos")}</span>
        </button>
        <LabsLabel flag="lijsten-delen" />
      </div>
      <Deelvenster lijst={menu.option} onChange={delen} />
    </div>
  );
}

/**
 * Onder de naam van de lijst die open staat: wie er meeleest, zodat je dat ziet vóór je schrijft. Bij je eigen lijst
 * opent het delen; bij de lijst van een collega staat er van wie hij is en wat je er mag.
 */
export function DeelRegel({ eigen, namen, van, onChange }: { eigen?: { id: string; name: string }; namen?: string; van?: GedeeldeLijst; onChange: () => void }) {
  if (van)
    return (
      <p className="muted deel-regel">
        <Share2 aria-hidden /> <span>{t(({ read: "lijstDelen.vanLezen", comment: "lijstDelen.vanReageren", edit: "lijstDelen.vanSchrijven" } as const)[van.level], { naam: van.owner.name })}</span>
      </p>
    );
  if (!eigen || !namen) return null;
  return (
    <div className="deel-regel">
      <Popover label={t("lijstDelen.knop")} width={380} triggerClassName="btn ghost small" trigger={<><Share2 aria-hidden /> <span>{t("lijstDelen.teken", { namen })}</span></>}>
        <Deelvenster lijst={eigen} onChange={onChange} />
      </Popover>
      <LabsLabel flag="lijsten-delen" />
    </div>
  );
}
