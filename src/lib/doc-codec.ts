import { deflateRawSync, inflateRawSync } from "node:zlib";

/**
 * Compacte, volledig achterwaarts compatibele compressie voor opgeslagen Yjs-snapshots (page_versions.doc).
 *
 * Waarom `\0HBZ` als voorvoegsel: in Yjs v1-updates is byte 0 het aantal clients in het struct-gedeelte. Als dat
 * 0 is, zijn er geen structs en kan byte 1 (aantal verwijderde clients) nooit 0x48 ('H') zijn gevolgd door 'BZ'.
 * Bestaande ongecomprimeerde versies beginnen dus nooit met deze 4 bytes en worden zonder migratie gelezen.
 */
const MAGIC = Buffer.from([0x00, 0x48, 0x42, 0x5a]);

/** Alleen comprimeren als het resultaat ook echt kleiner is (korte documenten blijven ongewijzigd). */
export function compressVersionDoc(raw: Buffer | Uint8Array): Buffer {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buf.byteLength < 64) return buf;
  if (isCompressedVersionDoc(buf)) return buf;
  const deflated = deflateRawSync(buf, { level: 6 });
  if (deflated.byteLength + MAGIC.byteLength >= buf.byteLength) return buf;
  return Buffer.concat([MAGIC, deflated]);
}

export function isCompressedVersionDoc(buf: Buffer | Uint8Array): boolean {
  return (
    buf.byteLength > MAGIC.byteLength &&
    buf[0] === MAGIC[0] &&
    buf[1] === MAGIC[1] &&
    buf[2] === MAGIC[2] &&
    buf[3] === MAGIC[3]
  );
}

/** Pakt een gecomprimeerde versie uit, of geeft een oude (ongecomprimeerde) versie direct terug. */
export function decompressVersionDoc(stored: Buffer | Uint8Array): Buffer {
  const buf = Buffer.isBuffer(stored) ? stored : Buffer.from(stored);
  if (!isCompressedVersionDoc(buf)) return buf;
  return inflateRawSync(buf.subarray(MAGIC.byteLength));
}
