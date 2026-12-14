/** Profielfoto (#45): wat de browser en de server allebei nodig hebben. */

/** De browser snijdt de foto vierkant uit en verkleint hem tot dit aantal pixels. */
export const AVATAR_SIZE = 256;

/** Ruim genoeg voor een foto van 256 bij 256, ook als de browser alleen PNG kan maken. */
export const MAX_AVATAR_BYTES = 1024 * 1024;

/** Per gebruiker met een foto: de versie ervan. Wie hier niet in staat, krijgt initialen. */
export type AvatarVersions = Record<string, string>;

/** De versie staat in het adres, zodat de browser een foto lang mag bewaren en een nieuwe foto toch meteen te zien is. */
export const avatarUrl = (userId: string, version: string) => `/api/files/avatar/${userId}?v=${version}`;

export const avatarVersion = (key: string) => key.slice(0, 8);

/** Het soort afbeelding volgens de inhoud, niet volgens wat de browser erover zegt. Iets anders (ook SVG) = null. */
export function imageTypeOf(data: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...data.subarray(from, to));
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}
