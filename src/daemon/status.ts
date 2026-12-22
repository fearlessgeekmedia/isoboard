import { getWeatherIcon } from "../icons";

export interface StatusInfo {
  temperatureF: number | null;
  weather: string;
  isDaytime?: boolean;
  alertCount: number;
}

/** One-line status bar text, e.g. "☀️ 72°F" or "🌧️ 58°F ⚠️2". */
export function formatStatus(info: StatusInfo): string {
  const icon = getWeatherIcon(info.weather, info.isDaytime);
  const temp = info.temperatureF !== null ? `${info.temperatureF}°F` : "N/A";
  const alerts = info.alertCount > 0 ? ` ⚠️${info.alertCount}` : "";
  return `${icon} ${temp}${alerts}`;
}
