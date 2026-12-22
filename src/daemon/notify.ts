import { spawnSync } from "node:child_process";
import type { Alert } from "../api";

export interface NotifyResult {
  ok: boolean;
  method: string;
}

export interface RunResult {
  status: number | null;
  stdout?: string;
}

export type NotifyRunner = (command: string, args: string[]) => RunResult;

export function defaultRunner(command: string, args: string[]): RunResult {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 10_000 });
  if (result.error) {
    return { status: null, stdout: "" };
  }
  return { status: result.status, stdout: result.stdout ?? "" };
}

function urgencyFor(severity: string): "low" | "normal" | "critical" {
  switch (severity) {
    case "Extreme":
    case "Severe":
      return "critical";
    case "Moderate":
      return "normal";
    default:
      return "low";
  }
}

export function formatAlertNotification(alert: Alert): { title: string; body: string; urgency: "low" | "normal" | "critical" } {
  const props = alert.properties;
  const title = props.event || "Weather Alert";
  const headline = props.headline && props.headline !== props.event ? props.headline : "";
  const area = props.areaDesc ? `Area: ${props.areaDesc}` : "";
  const body = [headline || props.description, area].filter(Boolean).join("\n").trim() || title;
  return { title, body, urgency: urgencyFor(props.severity) };
}

const GDBUS_ARGS = [
  "call",
  "--session",
  "--dest",
  "org.freedesktop.Notifications",
  "--object-path",
  "/org/freedesktop/Notifications",
  "--method",
  "org.freedesktop.Notifications.Notify",
];

/**
 * Send a desktop notification for one alert. Tries notify-send first, then
 * calls the notification D-Bus service directly with gdbus, then dbus-send.
 * On some systems notify-send is broken (libnotify symbol errors), so the
 * fallbacks keep alerts working.
 */
export function notifyAlert(alert: Alert, run: NotifyRunner = defaultRunner): NotifyResult {
  const { title, body, urgency } = formatAlertNotification(alert);

  const notifySend = run("notify-send", ["-a", "isoboardd", "-u", urgency, "-t", "10000", title, body]);
  if (notifySend.status === 0) {
    return { ok: true, method: "notify-send" };
  }

  const gdbus = run("gdbus", [...GDBUS_ARGS, "isoboardd", "0", "", title, body, "[]", "{}", "6000"]);
  if (gdbus.status === 0 && /\(\s*uint32\s+\d+/.test(gdbus.stdout ?? "")) {
    return { ok: true, method: "gdbus" };
  }

  const dbusSend = run("dbus-send", [
    "--session",
    "--dest=org.freedesktop.Notifications",
    "--type=method_call",
    "--print-reply",
    "/org/freedesktop/Notifications",
    "org.freedesktop.Notifications.Notify",
    "string:isoboardd",
    "uint32:0",
    "string:",
    `string:${title}`,
    `string:${body}`,
    "array:string:",
    "dict:string:string:",
    "uint32:6000",
  ]);
  if (dbusSend.status === 0) {
    return { ok: true, method: "dbus-send" };
  }

  return { ok: false, method: "none" };
}
