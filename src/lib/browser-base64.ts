/** De browser kan Base64 vaak direct uit een byte-array lezen en schrijven.
 * Oudere WebKit-versies hebben de tussenstap via een binaire tekst nodig. */
const bytes = Uint8Array as typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array };

export function fromB64(s: string): Uint8Array {
  if (bytes.fromBase64) return bytes.fromBase64(s);
  const binary = atob(s);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
  return data;
}

export function toB64(data: Uint8Array & { toBase64?: () => string }): string {
  if (data.toBase64) return data.toBase64();
  let binary = "";
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(binary);
}
