import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Alert } from "../api";
import { ensureParentDir } from "./paths";

export interface DaemonState {
  seenAlertIds: string[];
}

export function loadState(filePath: string): DaemonState {
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<DaemonState>;
    if (Array.isArray(parsed.seenAlertIds)) {
      return { seenAlertIds: parsed.seenAlertIds.filter((id): id is string => typeof id === "string") };
    }
  } catch {
    // Missing or corrupt state file: start fresh.
  }
  return { seenAlertIds: [] };
}

export function saveState(filePath: string, state: DaemonState): void {
  ensureParentDir(filePath);
  const tmp = `${filePath}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(state), "utf8");
  renameSync(tmp, filePath);
}

export function alertKey(alert: Alert): string {
  return alert.id || alert.properties?.id || "";
}

export function findNewAlerts(alerts: Alert[], seenAlertIds: string[]): Alert[] {
  const seen = new Set(seenAlertIds);
  const result: Alert[] = [];
  const added = new Set<string>();
  for (const alert of alerts) {
    const key = alertKey(alert);
    if (!key || seen.has(key) || added.has(key)) continue;
    added.add(key);
    result.push(alert);
  }
  return result;
}

/**
 * Keep only IDs of alerts that are still active, plus IDs that were notified
 * during this poll. Alerts whose notification failed are dropped so they are
 * retried on the next poll.
 */
export function nextSeenAlertIds(
  previousSeen: string[],
  activeAlerts: Alert[],
  notifiedKeys: Iterable<string>,
): string[] {
  const activeKeys = new Set(activeAlerts.map(alertKey).filter(Boolean));
  const next: string[] = [];
  for (const key of previousSeen) {
    if (activeKeys.has(key) && !next.includes(key)) next.push(key);
  }
  for (const key of notifiedKeys) {
    if (key && activeKeys.has(key) && !next.includes(key)) next.push(key);
  }
  return next;
}
