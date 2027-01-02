/** The browser runs the same Blood functions as the native Windows build. */
interface BloodExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  hb_path(id: number): number;
  hb_zoom(current: number, step: bigint): number;
}

export const bloodMenu = ["mijnWerk.titel", "inbox.titel", "borden.titel", "notities.titel", "focus.titel", "instellingen.titel"] as const;

export async function loadBlood(bytes: ArrayBuffer) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const api = instance.exports as unknown as BloodExports;
  api.__wasm_call_ctors();
  const data = new Uint8Array(api.memory.buffer);
  const decoder = new TextDecoder();
  const paths = bloodMenu.map((_, i) => {
    const start = api.hb_path(i);
    if (start < 1 || start >= data.length) throw new Error("Invalid Blood pointer");
    const bytes = data.subarray(start, start + 64);
    const length = bytes.indexOf(0);
    if (length <= 1) throw new Error("Invalid Blood path length");
    const path = decoder.decode(bytes.subarray(0, length));
    if (!/^\/[a-z-]+$/.test(path)) throw new Error("Invalid Blood path");
    return path;
  });
  return {
    paths,
    zoom: (current: number, step: -1 | 0 | 1) => Math.round(api.hb_zoom(current, BigInt(step)) * 100) / 100,
  };
}
