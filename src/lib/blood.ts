/** The browser runs the same Blood functions as the native Windows build. */
interface BloodExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(bytes: number, alignment: number): number;
  blood_free(pointer: number, bytes: number): void;
  hb_path(id: number, pointer: number, size: number): number;
  hb_zoom(current: number, step: bigint): number;
}

export const bloodMenu = ["mijnWerk.titel", "inbox.titel", "borden.titel", "notities.titel", "focus.titel", "instellingen.titel"] as const;

export async function loadBlood(bytes: ArrayBuffer) {
  const { instance } = await WebAssembly.instantiate(bytes);
  const api = instance.exports as unknown as BloodExports;
  api.__wasm_call_ctors();
  const capacity = 64;
  const pointer = api.blood_alloc(capacity, 8);
  if (!pointer) throw new Error("Blood allocation failed");
  try {
    const decoder = new TextDecoder();
    const paths = bloodMenu.map((_, i) => {
      const length = api.hb_path(i, pointer, capacity);
      if (length <= 1 || length > capacity) throw new Error("Invalid Blood path length");
      const path = decoder.decode(new Uint8Array(api.memory.buffer, pointer, length));
      if (!/^\/[a-z-]+$/.test(path)) throw new Error("Invalid Blood path");
      return path;
    });
    return {
      paths,
      zoom: (current: number, step: -1 | 0 | 1) => Math.round(api.hb_zoom(current, BigInt(step)) * 100) / 100,
    };
  } finally {
    api.blood_free(pointer, capacity);
  }
}
