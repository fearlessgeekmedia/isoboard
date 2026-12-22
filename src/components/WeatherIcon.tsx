import { getWeatherIcon } from "../icons";

export { getWeatherIcon };

export function WeatherIcon({ condition, isDaytime }: { condition: string; isDaytime?: boolean }) {
  const icon = getWeatherIcon(condition, isDaytime);
  return <text>{icon}</text>;
}
