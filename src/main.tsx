import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { App } from "./App";

function syncTerminalSize(renderer: { terminalWidth: number; terminalHeight: number }) {
  Object.defineProperty(process.stdout, "columns", { value: renderer.terminalWidth, writable: true, configurable: true });
  Object.defineProperty(process.stdout, "rows", { value: renderer.terminalHeight, writable: true, configurable: true });
  (globalThis as Record<string, unknown>).__wfCols = renderer.terminalWidth;
  (globalThis as Record<string, unknown>).__wfRows = renderer.terminalHeight;
}

const USAGE = `Usage: isoboard [options]

Options:
  --lat=<deg>       Latitude  (-90 to 90)      also: --lat <deg>, --latitude
  --long=<deg>      Longitude (-180 to 180)     also: --long <deg>, --lon, --lng, --longitude
  --refresh=<sec>   Auto-refresh interval in seconds (default: 300)
  -h, --help        Show this help

If no coordinates are given, the location is auto-detected from your IP address.

Examples:
  isoboard --lat=40.6461 --long=-111.4980
  isoboard --lat 40.6461 --long -111.4980
  isoboard 40.6461 -111.4980`;

const LAT_FLAGS = new Set(["--lat", "--latitude"]);
const LON_FLAGS = new Set(["--long", "--lon", "--lng", "--longitude"]);

interface ParsedArgs {
  lat?: number;
  lon?: number;
  refreshMs?: number;
  errors: string[];
  help: boolean;
}

/**
 * Parse CLI arguments, accepting both `--flag=value` and `--flag value` forms.
 * Anything that looks like a location flag but cannot be understood is reported
 * as an error instead of being silently dropped (which previously made the app
 * quietly fall back to IP geolocation and show the wrong city).
 */
export function parseCliArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = { errors: [], help: false };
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
    } else if (flag === "-h" || flag === "--help") {
      result.help = true;
    } else if (arg.startsWith("-") && !Number.isFinite(Number(arg))) {
      result.errors.push(`Unknown option: ${arg}`);
    } else {
      // Bare numbers (including negative longitudes) are the legacy positional form.
      positional.push(arg);
    }
  }

  // Legacy positional form: isoboard <lat> <lon>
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

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));

  if (parsed.help) {
    console.log(USAGE);
    return;
  }

  if (parsed.errors.length > 0) {
    for (const err of parsed.errors) console.error(`Error: ${err}`);
    console.error(`\n${USAGE}`);
    process.exit(1);
  }

  const initialLatLon =
    parsed.lat !== undefined && parsed.lon !== undefined
      ? { lat: parsed.lat, lon: parsed.lon }
      : undefined;

  if (parsed.refreshMs !== undefined) {
    process.env.ISOBOARD_REFRESH_INTERVAL = String(parsed.refreshMs / 1000);
  }

  Object.defineProperty(process.stdout, "isTTY", { value: true, writable: true, configurable: true });
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    useKittyKeyboard: {},
  });
  syncTerminalSize(renderer);
  (globalThis as Record<string, unknown>).__wfRenderer = renderer;
  process.on("SIGWINCH", () => syncTerminalSize(renderer));
  createRoot(renderer).render(<App initialLatLon={initialLatLon} />);
}

main().catch((err) => {
  console.error("Failed to start IsoBoard:", err);
  process.exit(1);
});
