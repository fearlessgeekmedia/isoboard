import { readFileSync, renameSync, writeFileSync } from "node:fs";
import {
  detectCoordinates,
  fetchCurrentConditions,
  fetchNwsAlerts,
  fetchNwsPoint,
} from "./api";
import type { LatLon } from "./types";
import { DAEMON_USAGE, parseDaemonArgs } from "./daemon/args";
import { pollWeather } from "./daemon/core";
import { ensureParentDir, getStateFilePath, getStatusFilePath } from "./daemon/paths";
import { loadState, saveState } from "./daemon/state";
import { notifyAlert } from "./daemon/notify";
import { openDashboard, Tray } from "./daemon/tray";

export function readStatusFile(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8").trim();
  } catch {
    return null;
  }
}

export function writeStatusFile(filePath: string, status: string): void {
  ensureParentDir(filePath);
  const tmp = `${filePath}.tmp-${process.pid}`;
  writeFileSync(tmp, `${status}\n`, "utf8");
  renameSync(tmp, filePath);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWatch(statusPath: string): Promise<void> {
  let last: string | null = null;
  const printIfChanged = () => {
    const current = readStatusFile(statusPath);
    if (current !== null && current !== last) {
      last = current;
      process.stdout.write(`${current}\n`);
    }
  };
  printIfChanged();
  // Poll the file: cheap, portable, and works whether or not the daemon is running.
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  while (!stopped) {
    await sleep(1000);
    if (!stopped) printIfChanged();
  }
}

async function main() {
  const parsed = parseDaemonArgs(process.argv.slice(2));

  if (parsed.help) {
    console.log(DAEMON_USAGE);
    return;
  }
  if (parsed.errors.length > 0) {
    for (const err of parsed.errors) console.error(`Error: ${err}`);
    console.error(`\n${DAEMON_USAGE}`);
    process.exit(1);
  }

  const statusPath = getStatusFilePath();
  const statePath = getStateFilePath();

  if (parsed.statusOnly) {
    const status = readStatusFile(statusPath);
    if (status !== null) console.log(status);
    return;
  }

  if (parsed.watch) {
    await runWatch(statusPath);
    return;
  }

  const refreshMs = parsed.refreshMs ?? Number(process.env.ISOBOARD_REFRESH_INTERVAL || 300) * 1000;
  let coords: LatLon | undefined =
    parsed.lat !== undefined && parsed.lon !== undefined ? { lat: parsed.lat, lon: parsed.lon } : undefined;
  let gridDataUrl: string | undefined;

  const log = (message: string) => console.error(`isoboardd: ${message}`);
  let tray: Tray | null = null;

  const tick = async (): Promise<boolean> => {
    if (!coords) {
      try {
        coords = await detectCoordinates();
      } catch (err) {
        log(`Location detection failed: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    }
    if (gridDataUrl === undefined) {
      try {
        const point = await fetchNwsPoint(coords.lat, coords.lon);
        gridDataUrl = point.properties.forecastGridData;
      } catch (err) {
        log(`NWS point lookup failed: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    }

    const result = await pollWeather(
      { lat: coords.lat, lon: coords.lon, gridDataUrl },
      {
        fetchCurrent: fetchCurrentConditions,
        fetchAlerts: fetchNwsAlerts,
        notify: parsed.noNotify ? null : notifyAlert,
        loadState: () => loadState(statePath),
        saveState: (state) => saveState(statePath, state),
        writeStatus: (status) => writeStatusFile(statusPath, status),
        log,
      },
    );
    if (result.newAlerts.length > 0) {
      log(`Notified about ${result.newAlerts.length} new alert(s)`);
    }
    if (tray && result.current) {
      tray.update({
        temperatureF: result.current.temperatureF,
        weather: result.current.weather,
        isDaytime: result.current.isDaytime,
        humidity: result.current.humidity,
        windSpeedMph: result.current.windSpeedMph,
        windDirection: result.current.windDirection,
        precipChance: result.current.precipChance,
        alerts: result.alertsOk ? result.activeAlerts : [],
      });
    }
    return result.currentOk;
  };

  if (parsed.once) {
    const ok = await tick();
    if (!ok) process.exit(1);
    return;
  }

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wake: (() => void) | null = null;
  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    wake?.();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      wake = resolve;
      timer = setTimeout(() => {
        wake = null;
        resolve();
      }, ms);
    });

  if (!parsed.noTray) {
    try {
      tray = await Tray.connect(openDashboard, log);
    } catch (err) {
      log(`Tray unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  log(`Started (refresh ${Math.round(refreshMs / 1000)}s, status file ${statusPath})`);
  await tick();
  while (!stopped) {
    await wait(refreshMs);
    if (stopped) break;
    await tick();
  }
  tray?.close();
  log("Stopped");
}

// Only start when executed directly, so tests can import helpers.
if (import.meta.main) {
  main().catch((err) => {
    console.error("Failed to start isoboardd:", err);
    process.exit(1);
  });
}
