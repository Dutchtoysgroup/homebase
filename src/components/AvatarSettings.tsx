"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AVATAR_SIZE } from "@/lib/avatar-model";
import { t } from "@/lib/teksten";
import { AvatarFace } from "./Avatar";
import { showToast } from "./Toast";

/** Het midden van de afbeelding, vierkant en verkleind. Zo gaan ook een grote foto en de locatie erin niet mee. */
async function toSquare(file: File): Promise<Blob> {
  // Ook browsers waarin createImageBitmap bepaalde JPG-profielen weigert.
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    // Een doorzichtig logo krijgt wit, anders schijnen de initialen erdoorheen.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("leeg"))), "image/jpeg", 0.9));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Instellingen: je profielfoto kiezen, vervangen of weghalen (#45). */
export function AvatarSettings({ userId, initials, hasPhoto }: { userId: string; initials: string; hasPhoto: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const send = async (init: RequestInit, done: string) => {
    const res = await fetch("/api/files/avatar", init);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      showToast(body?.error ?? t("profielfoto.mislukt"), { error: true });
      return;
    }
    showToast(done);
    router.refresh();
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch {
      showToast(t("profielfoto.mislukt"), { error: true });
    } finally {
      setBusy(false);
    }
  };
  const upload = (file: File) =>
    run(async () => {
      const photo = await toSquare(file).catch(() => null);
      if (!photo) return showToast(t("profielfoto.onleesbaar"), { error: true });
      const form = new FormData();
      form.set("file", photo, "profielfoto.jpg");
      await send({ method: "POST", body: form }, t("profielfoto.opgeslagen"));
    });

  return (
    <div className="avatar-settings">
      <span className="avatar large" aria-hidden><AvatarFace userId={userId}>{initials}</AvatarFace></span>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
      <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
        {t(busy ? "profielfoto.bezig" : hasPhoto ? "profielfoto.andere" : "profielfoto.kiezen")}
      </button>
      {hasPhoto && (
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void run(() => send({ method: "DELETE" }, t("profielfoto.weg")))}>
          {t("profielfoto.verwijderen")}
        </button>
      )}
    </div>
  );
}
