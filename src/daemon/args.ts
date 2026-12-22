export interface ParsedDaemonArgs {
  lat?: number;
  lon?: number;
  refreshMs?: number;
  errors: string[];
  help: boolean;
  once: boolean;
  statusOnly: boolean;
  watch: boolean;
  noNotify: boolean;
  noTray: boolean;
}

const LAT_FLAGS = new Set(["--lat", "--latitude"]);
const LON_FLAGS = new Set(["--long", "--lon", "--lng", "--longitude"]);

export const DAEMON_USAGE = `Usage: isoboardd [options]

Puts a weather icon and temperature in the status bar and sends desktop
notifications for new NWS weather alerts.

Options:
  --lat=<deg>       Latitude  (-90 to 90)      also: --lat <deg>, --latitude
  --long=<deg>      Longitude (-180 to 180)     also: --long <deg>, --lon, --lng, --longitude
  --refresh=<sec>   Weather refresh interval in seconds (default: 300)
  --once            Run one update and exit
  --status          Print the current status line and exit
  --watch           Print the status line when it changes (for status bars)
  --no-notify       Do not send alert notifications
  --no-tray         Do not add a tray icon
  -h, --help        Show this help

If no coordinates are given, the location is auto-detected from your IP address.

Examples:
  isoboardd
  isoboardd --lat=40.6461 --long=-111.4980
  isoboardd --status`;

/**
 * Parse isoboardd CLI arguments. Bad flags are reported as errors and never
 * silently turned into an IP geolocation fallback.
 */
export function parseDaemonArgs(argv: string[]): ParsedDaemonArgs {
  const result: ParsedDaemonArgs = {
    errors: [],
    help: false,
    once: false,
    statusOnly: false,
    watch: false,
    noNotify: false,
    noTray: false,
  };
  const positional: string[] = [];

  const toNumber = (raw: string, label: string): number | undefined => {
    const value = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(value)) {
      result.errors.push(`Invalid ${label} value: "${raw}"`);
      return undefined;
    }
    return value;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);

    const takeValue = (label: string): string | undefined => {
      if (inline !== undefined) return inline;
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith("-") && next !== "-" && !Number.isFinite(Number(next)))) {
        result.errors.push(`Missing value for ${flag}`);
        return undefined;
      }
      i++;
      return next;
    };

    if (LAT_FLAGS.has(flag) || LON_FLAGS.has(flag)) {
      const isLat = LAT_FLAGS.has(flag);
      const label = isLat ? "latitude" : "longitude";
      const raw = takeValue(label);
      if (raw === undefined) continue;
      const value = toNumber(raw, label);
      if (value === undefined) continue;
      const min = isLat ? -90 : -180;
      const max = isLat ? 90 : 180;
      if (value < min || value > max) {
        result.errors.push(`${label} out of range (${min} to ${max}): ${value}`);
        continue;
      }
      if (isLat) result.lat = value;
      else result.lon = value;
    } else if (flag === "--refresh") {
      const raw = takeValue("refresh");
      if (raw === undefined) continue;
      const value = toNumber(raw, "refresh");
      if (value === undefined) continue;
      if (value <= 0) {
        result.errors.push(`refresh must be a positive number of seconds: ${value}`);
        continue;
      }
      result.refreshMs = value * 1000;
    } else if (flag === "--once") {
      result.once = true;
    } else if (flag === "--status") {
      result.statusOnly = true;
    } else if (flag === "--watch") {
      result.watch = true;
    } else if (flag === "--no-notify") {
      result.noNotify = true;
    } else if (flag === "--no-tray") {
      result.noTray = true;
    } else if (flag === "-h" || flag === "--help") {
      result.help = true;
    } else if (arg.startsWith("-") && !Number.isFinite(Number(arg))) {
      result.errors.push(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (result.lat === undefined && result.lon === undefined && positional.length > 0) {
    if (positional.length === 2) {
      const lat = toNumber(positional[0]!, "latitude");
      const lon = toNumber(positional[1]!, "longitude");
      if (lat !== undefined && lon !== undefined && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        result.lat = lat;
        result.lon = lon;
        positional.length = 0;
      }
    }
    if (positional.length > 0) {
      result.errors.push(`Unexpected argument${positional.length > 1 ? "s" : ""}: ${positional.join(" ")}`);
    }
  } else if (positional.length > 0) {
    result.errors.push(`Unexpected argument${positional.length > 1 ? "s" : ""}: ${positional.join(" ")}`);
  }

  if ((result.lat === undefined) !== (result.lon === undefined) && result.errors.length === 0) {
    result.errors.push("Both --lat and --long must be provided together.");
  }

  return result;
}
