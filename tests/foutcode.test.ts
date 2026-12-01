import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CurrentUser } from "@/lib/access";

// Een tool die onverwacht faalt (zoals de server-editor in 1.22.0), zonder databank.
vi.mock("@/lib/api/tools", async (orig) => {
  const real = await orig<typeof import("@/lib/api/tools")>();
  return {
    ...real,
    runTool: vi.fn(async () => {
      throw new Error("geheim intern detail: Duplicate use of selection JSON ID");
    }),
  };
});

const { handleMcp } = await import("@/lib/api/mcp");
const user: CurrentUser = { id: "00000000-0000-4000-8000-000000000001", isAdmin: false, active: true, name: "Test", email: "t@test.local" };

describe("interne fouten", () => {
  it("geven via de MCP een foutcode die ook in de log staat, zonder interne details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const reply = (await handleMcp(user, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_page", arguments: {} } })) as {
      result: { isError: boolean; content: { text: string }[]; structuredContent: { errorCode: string } };
    };
    expect(reply.result.isError).toBe(true);
    const code = reply.result.structuredContent.errorCode;
    expect(code).toMatch(/^[0-9A-F]{10}$/);
    expect(reply.result.content[0].text).toContain(`foutcode ${code}`);
    expect(reply.result.content[0].text).not.toContain("geheim");
    expect(String(log.mock.calls[0][0])).toBe(`MCP-tool get_page mislukt [foutcode ${code}]`);
    log.mockRestore();
  });
});

describe("link-externals.sh", () => {
  it("maakt van gekopieerde Turbopack-pakketten weer symlinks naar node_modules", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "hb-link-"));
    for (const p of ["node_modules/@blocknote/core", "node_modules/yjs", ".next/node_modules/@blocknote/core-85a3538ba2c456a7", ".next/node_modules/yjs-46c2755bbda2bf05", ".next/node_modules/gewoon-pakket"]) {
      mkdirSync(path.join(dir, p), { recursive: true });
      writeFileSync(path.join(dir, p, "package.json"), "{}");
    }
    const run = () => execFileSync("bash", [path.resolve("scripts/link-externals.sh"), dir], { encoding: "utf8" });
    run();
    for (const [copy, real] of [
      [".next/node_modules/@blocknote/core-85a3538ba2c456a7", "node_modules/@blocknote/core"],
      [".next/node_modules/yjs-46c2755bbda2bf05", "node_modules/yjs"],
    ]) {
      expect(lstatSync(path.join(dir, copy)).isSymbolicLink()).toBe(true);
      expect(realpathSync(path.join(dir, copy))).toBe(realpathSync(path.join(dir, real)));
    }
    expect(lstatSync(path.join(dir, ".next/node_modules/gewoon-pakket")).isSymbolicLink()).toBe(false);
    // Tweede keer: niets meer te doen.
    expect(run()).toBe("");
    expect(readlinkSync(path.join(dir, ".next/node_modules/yjs-46c2755bbda2bf05"))).toContain("node_modules/yjs");
  });
});
