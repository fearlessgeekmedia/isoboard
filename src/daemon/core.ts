import type { Alert, CurrentConditions } from "../api";
import type { DaemonState } from "./state";
import { findNewAlerts, nextSeenAlertIds } from "./state";
import { formatStatus } from "./status";
import type { NotifyResult } from "./notify";

export interface PollTarget {
  lat: number;
  lon: number;
  gridDataUrl?: string;
}

export interface PollDeps {
  fetchCurrent: (gridDataUrl: string | undefined, lat: number, lon: number) => Promise<CurrentConditions>;
  fetchAlerts: (lat: number, lon: number) => Promise<Alert[]>;
  notify: ((alert: Alert) => NotifyResult) | null;
  loadState: () => DaemonState;
  saveState: (state: DaemonState) => void;
  writeStatus: (status: string) => void;
  log?: (message: string) => void;
}

export interface PollResult {
  status: string | null;
  current: CurrentConditions | null;
  currentOk: boolean;
  alertsOk: boolean;
  newAlerts: Alert[];
  activeAlerts: Alert[];
  notifyFailures: number;
}

export async function pollWeather(target: PollTarget, deps: PollDeps): Promise<PollResult> {
  const [currentResult, alertsResult] = await Promise.allSettled([
    deps.fetchCurrent(target.gridDataUrl, target.lat, target.lon),
    deps.fetchAlerts(target.lat, target.lon),
  ]);

  let activeAlerts: Alert[] = [];
  const newAlerts: Alert[] = [];
  let alertsOk = false;
  let notifyFailures = 0;

  if (alertsResult.status === "fulfilled") {
    alertsOk = true;
    activeAlerts = alertsResult.value;
    const state = deps.loadState();
    const fresh = findNewAlerts(activeAlerts, state.seenAlertIds);
    const notifiedKeys: string[] = [];

    for (const alert of fresh) {
      newAlerts.push(alert);
      if (deps.notify) {
        const result = deps.notify(alert);
        if (result.ok) {
          notifiedKeys.push(alert.properties?.id || alert.id);
        } else {
          notifyFailures++;
          deps.log?.(`Notification failed for "${alert.properties?.event ?? alert.id}" (${result.method})`);
        }
      } else {
        notifiedKeys.push(alert.properties?.id || alert.id);
      }
    }

    const nextSeen = nextSeenAlertIds(state.seenAlertIds, activeAlerts, notifiedKeys);
    if (nextSeen.length !== state.seenAlertIds.length || nextSeen.some((id, i) => id !== state.seenAlertIds[i])) {
      deps.saveState({ seenAlertIds: nextSeen });
    } else if (fresh.length > 0) {
      deps.saveState({ seenAlertIds: nextSeen });
    }
  } else {
    deps.log?.(`Alert fetch failed: ${errorMessage(alertsResult.reason)}`);
  }

  let status: string | null = null;
  let current: CurrentConditions | null = null;
  if (currentResult.status === "fulfilled") {
    current = currentResult.value;
    status = formatStatus({
      temperatureF: current.temperatureF,
      weather: current.weather,
      isDaytime: current.isDaytime,
      alertCount: alertsOk ? activeAlerts.length : 0,
    });
    deps.writeStatus(status);
  } else {
    deps.log?.(`Weather fetch failed: ${errorMessage(currentResult.reason)}`);
  }

  return { status, current, currentOk: currentResult.status === "fulfilled", alertsOk, newAlerts, activeAlerts, notifyFailures };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
