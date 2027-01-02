import { expect, it } from "vitest";
import { fromB64, toB64 } from "@/lib/browser-base64";

it("round-trips empty, offset, multi-block and padded document updates", () => {
  const block = Uint8Array.from({ length: 131072 }, (_, i) => (i * 73) & 255);
  for (const n of [0, 1, 2, 3, 255, 0x8000, 0x8001, 110000]) {
    const data = block.subarray(7, 7 + n);
    const encoded = Buffer.from(data).toString("base64");
    expect(toB64(data)).toBe(encoded);
    expect(Buffer.from(fromB64(encoded)).equals(Buffer.from(data))).toBe(true);
  }
  expect(() => fromB64("@@")).toThrow();
});
