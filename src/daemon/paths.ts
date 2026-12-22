import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

export function getStatusFilePath(
  env: Record<string, string | undefined> = process.env,
  uid: number = typeof process.getuid === "function" ? process.getuid() : 0,
): string {
  const runtimeDir = env.XDG_RUNTIME_DIR;
  if (runtimeDir && runtimeDir.trim() !== "") {
    return join(runtimeDir, "isoboardd", "status");
  }
  return join("/tmp", `isoboardd-${uid}`, "status");
}

export function getStateFilePath(env: Record<string, string | undefined> = process.env): string {
  const stateHome = env.XDG_STATE_HOME;
  const base = stateHome && stateHome.trim() !== "" ? stateHome : join(env.HOME ?? ".", ".local", "state");
  return join(base, "isoboardd", "state.json");
}

export function ensureParentDir(filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
}
