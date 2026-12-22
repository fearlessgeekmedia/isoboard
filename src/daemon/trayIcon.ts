export type WeatherKind = "clear" | "cloudy" | "rain" | "snow" | "storm" | "fog";

export interface TrayPixmap {
  width: number;
  height: number;
  /** ARGB32, network byte order (a, r, g, b) per pixel. */
  data: Buffer;
}

type Color = [number, number, number];

export function weatherKind(weather: string, isDaytime?: boolean): WeatherKind {
  const lower = weather.toLowerCase();
  if (lower.includes("thunder") || lower.includes("storm") || lower.includes("tornado") || lower.includes("squall")) {
    return "storm";
  }
  if (lower.includes("rain") || lower.includes("drizzle") || lower.includes("shower") || lower.includes("sleet") || lower.includes("hail")) {
    return "rain";
  }
  if (lower.includes("snow") || lower.includes("flurr") || lower.includes("ice")) {
    return "snow";
  }
  if (lower.includes("fog") || lower.includes("mist") || lower.includes("haze") || lower.includes("smoke") || lower.includes("dust")) {
    return "fog";
  }
  if (lower.includes("cloud") || lower.includes("overcast") || lower.includes("partly") || lower.includes("mostly")) {
    return "cloudy";
  }
  return "clear";
}

/** Freedesktop icon-theme name for the condition. */
export function themedIconName(weather: string, isDaytime?: boolean): string {
  const lower = weather.toLowerCase();
  const night = isDaytime === false || lower.startsWith("night_");
  switch (weatherKind(weather, isDaytime)) {
    case "clear":
      return night ? "weather-clear-night" : "weather-clear";
    case "cloudy":
      return lower.includes("overcast") || lower.includes("mostly") ? "weather-overcast" : "weather-few-clouds";
    case "rain":
      return "weather-showers";
    case "snow":
      return "weather-snow";
    case "storm":
      return "weather-storm";
    case "fog":
      return "weather-fog";
  }
}

const SUN: Color = [255, 196, 54];
const SUN_CORE: Color = [255, 226, 120];
const MOON: Color = [226, 226, 200];
const CLOUD: Color = [240, 244, 250];
const CLOUD_SHADE: Color = [186, 198, 216];
const RAIN: Color = [84, 164, 255];
const SNOW: Color = [240, 248, 255];
const LIGHTNING: Color = [255, 222, 64];
const FOG: Color = [156, 168, 186];
const ALERT: Color = [232, 64, 64];
const TEXT: Color = [240, 244, 250];

function makeCanvas(width: number, height: number) {
  const data = Buffer.alloc(width * height * 4);
  const set = (x: number, y: number, color: Color, alpha = 255) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    data[i] = alpha;
    data[i + 1] = color[0]!;
    data[i + 2] = color[1]!;
    data[i + 3] = color[2]!;
  };
  const clear = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 0;
  };
  const circle = (cx: number, cy: number, r: number, color: Color) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r * r) set(x, y, color);
      }
    }
  };
  const cutCircle = (cx: number, cy: number, r: number) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r * r) clear(x, y);
      }
    }
  };
  const rect = (x: number, y: number, w: number, h: number, color: Color) => {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) set(xx, yy, color);
    }
  };
  return { width, height, data, set, clear, circle, cutCircle, rect };
}

/**
 * Square 16x16 pixel-art weather icon. Tray hosts size icons to 16-24 px, so a
 * square source stays sharp, unlike a wide image with text beside the glyph.
 */
export function buildWeatherPixmap(weather: string, isDaytime?: boolean, alertCount = 0): TrayPixmap {
  const width = 16;
  const height = 16;
  const c = makeCanvas(width, height);
  const lower = weather.toLowerCase();
  const night = isDaytime === false || lower.startsWith("night_");
  const kind = weatherKind(weather, isDaytime);

  const drawSun = (cx: number, cy: number, r: number) => {
    c.circle(cx, cy, r, SUN);
    c.circle(cx, cy, Math.max(1, r - 2), SUN_CORE);
    if (r >= 4) {
      c.set(cx, cy - r - 1, SUN);
      c.set(cx, cy + r + 1, SUN);
      c.set(cx - r - 1, cy, SUN);
      c.set(cx + r + 1, cy, SUN);
    }
  };
  const drawMoon = (cx: number, cy: number, r: number) => {
    c.circle(cx, cy, r, MOON);
    c.cutCircle(cx + r * 0.55, cy - r * 0.35, r * 0.8);
  };
  const drawCloud = (yOffset = 0) => {
    c.circle(5, 9 + yOffset, 3.2, CLOUD);
    c.circle(8, 7 + yOffset, 3.2, CLOUD);
    c.circle(11, 9 + yOffset, 2.8, CLOUD);
    c.rect(3, 9 + yOffset, 10, 3, CLOUD);
    c.rect(4, 11 + yOffset, 8, 1, CLOUD_SHADE);
  };

  if (kind === "clear") {
    if (night) drawMoon(8, 8, 5);
    else drawSun(8, 8, 4);
  } else {
    if (night && kind === "cloudy") drawMoon(11, 3, 2.6);
    else if (kind === "cloudy") drawSun(11, 3, 2.6);
    drawCloud(kind === "cloudy" ? 1 : 0);

    if (kind === "rain") {
      for (const x of [4, 8, 12]) {
        c.set(x, 13, RAIN);
        c.set(x, 14, RAIN);
        c.set(x - 1, 15, RAIN);
      }
    } else if (kind === "snow") {
      for (const [x, y] of [[4, 13], [8, 14], [12, 13], [6, 15], [10, 15]]) {
        c.set(x!, y!, SNOW);
      }
    } else if (kind === "storm") {
      for (const [x, y] of [[8, 12], [7, 13], [8, 13], [6, 14], [7, 14], [6, 15]]) {
        c.set(x!, y!, LIGHTNING);
      }
    } else if (kind === "fog") {
      for (const [x, y, w] of [[3, 13, 10], [5, 15, 8]]) {
        for (let xx = x!; xx < x! + w!; xx++) c.set(xx, y!, FOG);
      }
    }
  }

  if (alertCount > 0) {
    c.circle(13, 3, 2, ALERT);
  }

  return { width, height, data: c.data };
}

/** Nearest-neighbour 2x scale, crisp for pixel art on high-DPI trays. */
export function scalePixmap(pixmap: TrayPixmap, factor: number): TrayPixmap {
  const width = pixmap.width * factor;
  const height = pixmap.height * factor;
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = Math.floor(x / factor);
      const sy = Math.floor(y / factor);
      const si = (sy * pixmap.width + sx) * 4;
      const di = (y * width + x) * 4;
      pixmap.data.copy(data, di, si, si + 4);
    }
  }
  return { width, height, data };
}

// 3x5 pixel font: large digits fit a 16x16 icon. Top row is not used by digits,
// so a small degree mark can sit in the corner next to a two-digit reading.
const DIGITS: Record<string, string[]> = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "001", "001", "001"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
  "-": ["000", "000", "111", "000", "000"],
};

export function temperatureLabel(temperatureF: number | null): string {
  if (temperatureF === null || !Number.isFinite(temperatureF)) return "--°";
  return `${Math.round(temperatureF)}°`;
}

/** Square 16x16 icon with the temperature in a bold pixel font. */
export function buildTemperaturePixmap(temperatureF: number | null): TrayPixmap {
  const width = 16;
  const height = 16;
  const c = makeCanvas(width, height);
  const numeric = temperatureF === null || !Number.isFinite(temperatureF) ? "--" : `${Math.round(temperatureF)}`;
  const chars = [...numeric];
  const scale = chars.length <= 2 ? 2 : 1;
  const glyphW = 3 * scale;
  const glyphH = 5 * scale;
  const gap = scale;
  const showDegree = chars.length <= 2;
  const textWidth = chars.length * glyphW + (chars.length - 1) * gap;
  const degreeWidth = showDegree ? 2 : 0;
  const totalWidth = textWidth + (showDegree ? gap + degreeWidth : 0);
  const startX = Math.max(0, Math.floor((width - totalWidth) / 2));
  const startY = Math.floor((height - glyphH) / 2);

  let cursor = startX;
  for (const char of chars) {
    const rows = DIGITS[char];
    if (rows) {
      for (let row = 0; row < rows.length; row++) {
        const line = rows[row]!;
        for (let col = 0; col < line.length; col++) {
          if (line[col] !== "1") continue;
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              c.set(cursor + col * scale + dx, startY + row * scale + dy, TEXT);
            }
          }
        }
      }
    }
    cursor += glyphW + gap;
  }

  if (showDegree) {
    const dx = startX + textWidth + gap;
    c.rect(dx, startY, 2, 2, TEXT);
  }

  return { width, height, data: c.data };
}
