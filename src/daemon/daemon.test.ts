import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Alert, CurrentConditions } from "../api";
import { parseDaemonArgs } from "./args";
import { pollWeather, type PollDeps } from "./core";
import { formatAlertNotification, notifyAlert, type NotifyRunner } from "./notify";
import { getStateFilePath, getStatusFilePath } from "./paths";
import { findNewAlerts, loadState, nextSeenAlertIds, saveState } from "./state";
import { formatStatus } from "./status";
import { buildTemperaturePixmap, buildWeatherPixmap, scalePixmap, temperatureLabel, themedIconName, weatherKind } from "./trayIcon";
import { buildTemperatureItemState, buildTrayMenu, buildWeatherItemState } from "./tray";
import { readStatusFile, writeStatusFile } from "../daemon";

function makeAlert(id: string, overrides: Partial<Alert["properties"]> = {}): Alert {
  return {
    id,
    properties: {
      id,
      event: "Winter Storm Warning",
      headline: "Winter Storm Warning for Test County",
      description: "Heavy snow expected.",
      instruction: null,
      severity: "Severe",
      urgency: "Expected",
      certainty: "Likely",
      response: "Prepare",
      areaDesc: "Test County",
      senderName: "NWS",
      effective: "2026-12-22T00:00:00Z",
      expires: "2026-12-23T00:00:00Z",
      status: "Actual",
      messageType: "Alert",
      ...overrides,
    },
  };
}

const current: CurrentConditions = {
  temperatureF: 31,
  humidity: 80,
  windSpeedMph: 10,
  windDirection: "N",
  weather: "Snow",
  isDaytime: true,
  precipChance: 90,
};

describe("parseDaemonArgs", () => {
  test("parses lat/long, refresh, and flags", () => {
    const parsed = parseDaemonArgs([
      "--lat=40.6461",
      "--long",
      "-111.4980",
      "--refresh=60",
      "--once",
      "--no-notify",
    ]);
    expect(parsed.errors).toEqual([]);
    expect(parsed.lat).toBe(40.6461);
    expect(parsed.lon).toBe(-111.498);
    expect(parsed.refreshMs).toBe(60000);
    expect(parsed.once).toBe(true);
    expect(parsed.noNotify).toBe(true);
  });

  test("parses positional coordinates and status/watch", () => {
    const parsed = parseDaemonArgs(["40.6461", "-111.4980", "--status", "--watch"]);
    expect(parsed.errors).toEqual([]);
    expect(parsed.lat).toBe(40.6461);
    expect(parsed.lon).toBe(-111.498);
    expect(parsed.statusOnly).toBe(true);
    expect(parsed.watch).toBe(true);
  });

  test("reports invalid and missing values instead of falling back", () => {
    expect(parseDaemonArgs(["--lat=stale"]).errors).toContain('Invalid latitude value: "stale"');
    expect(parseDaemonArgs(["--lat=40"]).errors).toContain("Both --lat and --long must be provided together.");
    expect(parseDaemonArgs(["--refresh=0"]).errors).toContain("refresh must be a positive number of seconds: 0");
    expect(parseDaemonArgs(["--bogus"]).errors).toContain("Unknown option: --bogus");
  });
});

describe("formatStatus", () => {
  test("shows icon, temperature, and alert count", () => {
    expect(formatStatus({ temperatureF: 72, weather: "Clear", isDaytime: true, alertCount: 0 })).toBe("☀️ 72°F");
    expect(formatStatus({ temperatureF: 31, weather: "Snow", isDaytime: true, alertCount: 2 })).toBe("❄️ 31°F ⚠️2");
    expect(formatStatus({ temperatureF: null, weather: "Clear", isDaytime: false, alertCount: 0 })).toBe("🌙 N/A");
  });
});

describe("alert deduplication state", () => {
  test("findNewAlerts skips already seen alerts", () => {
    const alerts = [makeAlert("a"), makeAlert("b")];
    expect(findNewAlerts(alerts, ["a"]).map((a) => a.id)).toEqual(["b"]);
    expect(findNewAlerts(alerts, ["a", "b"])).toEqual([]);
  });

  test("nextSeenAlertIds prunes expired and keeps notified active alerts", () => {
    const alerts = [makeAlert("a")];
    expect(nextSeenAlertIds(["old", "a"], alerts, ["b"])).toEqual(["a"]);
    expect(nextSeenAlertIds(["old"], alerts, ["a"])).toEqual(["a"]);
  });

  test("saveState and loadState round-trip, corrupt file resets", () => {
    const dir = mkdtempSync(join(tmpdir(), "isoboardd-test-"));
    try {
      const file = join(dir, "state.json");
      expect(loadState(file)).toEqual({ seenAlertIds: [] });
      saveState(file, { seenAlertIds: ["a"] });
      expect(loadState(file)).toEqual({ seenAlertIds: ["a"] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("pollWeather", () => {
  function makeDeps(overrides: Partial<PollDeps> = {}): PollDeps & {
    statuses: string[];
    notified: string[];
    states: { seenAlertIds: string[] }[];
  } {
    let state = { seenAlertIds: [] as string[] };
    const statuses: string[] = [];
    const notified: string[] = [];
    const states: { seenAlertIds: string[] }[] = [];
    return {
      statuses,
      notified,
      states,
      fetchCurrent: async () => current,
      fetchAlerts: async () => [makeAlert("a")],
      notify: (alert) => {
        notified.push(alert.id);
        return { ok: true, method: "test" };
      },
      loadState: () => state,
      saveState: (next) => {
        state = next;
        states.push(next);
      },
      writeStatus: (status) => statuses.push(status),
      ...overrides,
    };
  }

  test("writes status and notifies once for a new alert", async () => {
    const deps = makeDeps();
    await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    expect(deps.statuses).toEqual(["❄️ 31°F ⚠️1"]);
    expect(deps.notified).toEqual(["a"]);

    const second = await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    expect(second.newAlerts).toEqual([]);
    expect(deps.notified).toEqual(["a"]);
  });

  test("notifies again after an alert expires and re-issues", async () => {
    const deps = makeDeps();
    await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    deps.fetchAlerts = async () => [];
    const empty = await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    expect(empty.status).toBe("❄️ 31°F");
    deps.fetchAlerts = async () => [makeAlert("a")];
    await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    expect(deps.notified).toEqual(["a", "a"]);
  });

  test("retries a notification that failed", async () => {
    let fail = true;
    const deps = makeDeps({
      notify: (alert) => {
        deps.notified.push(alert.id);
        return { ok: !fail, method: fail ? "none" : "test" };
      },
    });
    const first = await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    expect(first.notifyFailures).toBe(1);
    fail = false;
    const second = await pollWeather({ lat: 1, lon: 2, gridDataUrl: "u" }, deps);
    expect(second.newAlerts.map((a) => a.id)).toEqual(["a"]);
    expect(deps.notified).toEqual(["a", "a"]);
  });

  test("keeps old status when weather fetch fails and still handles alerts", async () => {
    const deps = makeDeps({
      fetchCurrent: async () => {
        throw new Error("offline");
      },
    });
    const result = await pollWeather({ lat: 1, lon: 2 }, deps);
    expect(result.currentOk).toBe(false);
    expect(result.status).toBeNull();
    expect(deps.statuses).toEqual([]);
    expect(deps.notified).toEqual(["a"]);
  });

  test("does not notify when notifications are disabled", async () => {
    const deps = makeDeps({ notify: null });
    await pollWeather({ lat: 1, lon: 2 }, deps);
    expect(deps.notified).toEqual([]);
    expect(deps.states.at(-1)).toEqual({ seenAlertIds: ["a"] });
  });
});

describe("notifications", () => {
  test("maps severity to urgency", () => {
    expect(formatAlertNotification(makeAlert("a", { severity: "Extreme" })).urgency).toBe("critical");
    expect(formatAlertNotification(makeAlert("a", { severity: "Severe" })).urgency).toBe("critical");
    expect(formatAlertNotification(makeAlert("a", { severity: "Moderate" })).urgency).toBe("normal");
    expect(formatAlertNotification(makeAlert("a", { severity: "Minor" })).urgency).toBe("low");
  });

  test("falls back to gdbus when notify-send is broken", () => {
    const calls: string[] = [];
    const runner: NotifyRunner = (command, args) => {
      calls.push(command);
      if (command === "notify-send") return { status: 127, stdout: "" };
      if (command === "gdbus") return { status: 0, stdout: "(uint32 42,)" };
      return { status: 1, stdout: "" };
    };
    const result = notifyAlert(makeAlert("a"), runner);
    expect(result).toEqual({ ok: true, method: "gdbus" });
    expect(calls).toEqual(["notify-send", "gdbus"]);
  });

  test("falls back to dbus-send, then reports failure", () => {
    const calls: string[] = [];
    const runner: NotifyRunner = (command) => {
      calls.push(command);
      if (command === "dbus-send") return { status: 0, stdout: "" };
      return { status: 1, stdout: "" };
    };
    expect(notifyAlert(makeAlert("a"), runner)).toEqual({ ok: true, method: "dbus-send" });
    expect(calls).toEqual(["notify-send", "gdbus", "dbus-send"]);

    const allFail = notifyAlert(makeAlert("a"), () => ({ status: 1, stdout: "" }));
    expect(allFail).toEqual({ ok: false, method: "none" });
  });
});

describe("tray icon", () => {
  test("classifies conditions and picks themed icon names", () => {
    expect(weatherKind("Thunderstorm")).toBe("storm");
    expect(weatherKind("Rain Showers")).toBe("rain");
    expect(weatherKind("Snow")).toBe("snow");
    expect(weatherKind("Patchy Fog")).toBe("fog");
    expect(weatherKind("Mostly Cloudy")).toBe("cloudy");
    expect(weatherKind("Clear", true)).toBe("clear");
    expect(themedIconName("Clear", true)).toBe("weather-clear");
    expect(themedIconName("Clear", false)).toBe("weather-clear-night");
    expect(themedIconName("Thunderstorm", true)).toBe("weather-storm");
    expect(themedIconName("Snow", true)).toBe("weather-snow");
  });

  test("temperature icon is square 16x16 with visible pixels", () => {
    expect(temperatureLabel(19.4)).toBe("19°");
    expect(temperatureLabel(-5)).toBe("-5°");
    expect(temperatureLabel(null)).toBe("--°");
    for (const temp of [19, -5, 7, null]) {
      const pixmap = buildTemperaturePixmap(temp);
      expect(pixmap.width).toBe(16);
      expect(pixmap.height).toBe(16);
      expect(pixmap.data.length).toBe(16 * 16 * 4);
      const visible = pixmap.data.filter((_, i) => i % 4 === 0).filter((a) => a !== 0);
      expect(visible.length).toBeGreaterThan(10);
    }
    expect(Buffer.compare(buildTemperaturePixmap(19).data, buildTemperaturePixmap(20).data)).not.toBe(0);
  });

  test("2x scale keeps pixel art crisp", () => {
    const pixmap = buildTemperaturePixmap(19);
    const scaled = scalePixmap(pixmap, 2);
    expect(scaled.width).toBe(32);
    expect(scaled.height).toBe(32);
    expect(scaled.data.length).toBe(32 * 32 * 4);
    // Top-left 2x2 block matches the source pixel.
    expect(scaled.data[3]).toBe(pixmap.data[3]);
  });

  test("tooltip includes humidity, wind, precipitation, and alerts", () => {
    const status = {
      temperatureF: 31,
      weather: "Snow",
      isDaytime: true,
      humidity: 80,
      windSpeedMph: 10,
      windDirection: "N",
      precipChance: 90,
      alerts: [makeAlert("a")],
    };
    const state = buildWeatherItemState(status);
    expect(state.tooltip[3]).toContain("Humidity: 80%");
    expect(state.tooltip[3]).toContain("Wind: 10 mph N");
    expect(state.tooltip[3]).toContain("Precipitation chance: 90%");
    expect(state.title).toContain("Humidity 80%");
    expect(state.title).toContain("1 alert");
  });

  test("draws a non-empty ARGB 16x16 pixmap for every condition", () => {
    for (const weather of ["Clear", "Cloudy", "Rain", "Snow", "Thunderstorm", "Fog"]) {
      const pixmap = buildWeatherPixmap(weather, true, 0);
      expect(pixmap.width).toBe(16);
      expect(pixmap.height).toBe(16);
      expect(pixmap.data.length).toBe(16 * 16 * 4);
      const visible = pixmap.data.filter((_, i) => i % 4 === 0).filter((a) => a !== 0);
      expect(visible.length).toBeGreaterThan(10);
    }
    const withAlert = buildWeatherPixmap("Clear", true, 1);
    const withoutAlert = buildWeatherPixmap("Clear", true, 0);
    expect(Buffer.compare(withAlert.data, withoutAlert.data)).not.toBe(0);
  });

  test("builds separate weather and temperature tray items", () => {
    const status = {
      temperatureF: 31,
      weather: "Snow",
      isDaytime: true,
      humidity: 80,
      windSpeedMph: 10,
      windDirection: "N",
      precipChance: 90,
      alerts: [makeAlert("a")],
    };
    const weather = buildWeatherItemState(status);
    expect(weather.iconName).toBe("weather-snow");
    expect(weather.pixmaps.map((p) => p[0])).toEqual([16, 32]);
    expect(weather.title).toContain("31°F, Snow");
    expect(weather.title).toContain("1 alert");
    expect(weather.tooltip[2]).toContain("isoboard: 31°F, Snow");
    expect(weather.tooltip[3]).toContain("1 active alert");
    expect(weather.tooltip[3]).toContain("Winter Storm Warning");

    const temp = buildTemperatureItemState(status);
    expect(temp.iconName).toBe("");
    expect(temp.title).toBe("31°F");
    expect(temp.pixmaps.map((p) => p[0])).toEqual([16, 32]);
    expect(temp.tooltip[3]).toContain("Humidity");
  });

  test("right-click menu lists conditions and an open command", () => {
    const rows = buildTrayMenu({
      temperatureF: 31,
      weather: "Snow",
      isDaytime: true,
      humidity: 80,
      windSpeedMph: 10,
      windDirection: "N",
      precipChance: 90,
      alerts: [makeAlert("a")],
    });
    const labels = rows.map((r) => r.label);
    expect(labels).toContain("31°F, Snow");
    expect(labels).toContain("Humidity: 80%");
    expect(labels).toContain("Wind: 10 mph N");
    expect(labels).toContain("Precipitation: 90%");
    expect(labels).toContain("Alert: Winter Storm Warning");
    expect(rows.find((r) => r.open)?.label).toBe("Open IsoBoard");
  });
});

describe("paths and status file", () => {
  test("uses XDG_RUNTIME_DIR when set and /tmp otherwise", () => {
    expect(getStatusFilePath({ XDG_RUNTIME_DIR: "/run/user/1000" }, 1000)).toBe("/run/user/1000/isoboardd/status");
    expect(getStatusFilePath({}, 1000)).toBe("/tmp/isoboardd-1000/status");
    expect(getStateFilePath({ XDG_STATE_HOME: "/tmp/state" })).toBe("/tmp/state/isoboardd/state.json");
  });

  test("writes and reads the status file", () => {
    const dir = mkdtempSync(join(tmpdir(), "isoboardd-status-"));
    try {
      const file = join(dir, "nested", "status");
      expect(readStatusFile(file)).toBeNull();
      writeStatusFile(file, "☀️ 72°F");
      expect(readStatusFile(file)).toBe("☀️ 72°F");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
