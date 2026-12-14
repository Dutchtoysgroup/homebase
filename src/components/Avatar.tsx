"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { avatarUrl, type AvatarVersions } from "@/lib/avatar-model";

const AvatarContext = createContext<AvatarVersions>({});

/** Wie een profielfoto heeft (#45), één keer opgehaald in de werkplek-layout en overal te gebruiken. */
export function AvatarProvider({ versions, children }: { versions: AvatarVersions; children: ReactNode }) {
  return <AvatarContext.Provider value={versions}>{children}</AvatarContext.Provider>;
}

/**
 * De inhoud van een rondje (.avatar of .mb-avatar): de profielfoto, of anders de initialen (`children`). Ook als de foto
 * niet laadt, blijven de initialen staan.
 */
export function AvatarFace({ userId, children }: { userId: string | null | undefined; children: ReactNode }) {
  const version = useContext(AvatarContext)[userId ?? ""];
  const [failed, setFailed] = useState<string | null>(null);
  if (!userId || !version || failed === version) return <>{children}</>;
  return (
    <>
      {children}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="avatar-img" src={avatarUrl(userId, version)} alt="" draggable={false} decoding="async" onError={() => setFailed(version)} />
    </>
  );
}
