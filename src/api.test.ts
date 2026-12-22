import { describe, expect, test } from "bun:test";
import { formatGridWeather, parseValidTime, selectCurrentValue } from "./api";

const NOW = Date.parse("2026-12-22T22:30:00Z");

describe("parseValidTime", () => {
  test("parses start and ISO duration", () => {
    const span = parseValidTime("2026-12-22T15:00:00+00:00/PT9H");
    expect(span).toEqual({ start: Date.parse("2026-12-22T15:00:00Z"), end: Date.parse("2026-12-23T00:00:00Z") });
  });

  test("parses multi-day duration", () => {
    const span = parseValidTime("2026-12-23T09:00:00+00:00/P2DT9H");
    expect(span?.end).toBe(Date.parse("2026-12-25T18:00:00Z"));
  });

  test("returns null for malformed input", () => {
    expect(parseValidTime("nope")).toBeNull();
    expect(parseValidTime("2026-12-22T15:00:00Z/PT0H")).toBeNull();
    expect(parseValidTime("2026-12-22T15:00:00Z/bad")).toBeNull();
  });
});

describe("selectCurrentValue", () => {
  const values = [
    { validTime: "2026-12-22T19:00:00+00:00/PT3H", value: "a" },
    { validTime: "2026-12-22T22:00:00+00:00/PT1H", value: "b" },
    { validTime: "2026-12-22T23:00:00+00:00/PT1H", value: "c" },
  ];

  test("picks the entry whose interval covers now, even mid-interval", () => {
    expect(selectCurrentValue(values, Date.parse("2026-12-22T20:30:00Z"))?.value).toBe("a");
    expect(selectCurrentValue(values, NOW)?.value).toBe("b");
  });

  test("uses the next upcoming entry when now is before the first", () => {
    expect(selectCurrentValue(values, Date.parse("2026-12-22T12:00:00Z"))?.value).toBe("a");
  });

  test("keeps the most recent entry when now is after the last", () => {
    expect(selectCurrentValue(values, Date.parse("2026-12-23T05:00:00Z"))?.value).toBe("c");
  });

  test("falls back to the first entry when no validTime can be parsed", () => {
    expect(selectCurrentValue([{ validTime: "bad", value: "x" }], NOW)?.value).toBe("x");
    expect(selectCurrentValue([], NOW)).toBeUndefined();
  });
});

describe("formatGridWeather", () => {
  test("formats NWS weather record arrays", () => {
    expect(
      formatGridWeather([{ coverage: "likely", weather: "snow", intensity: "light" }]),
    ).toBe("Light Snow");
  });

  test("joins multiple conditions and handles empty values", () => {
    expect(
      formatGridWeather([
        { weather: "snow", intensity: "light" },
        { weather: "rain", intensity: "" },
      ]),
    ).toBe("Light Snow, Rain");
    expect(formatGridWeather([])).toBe("Clear");
    expect(formatGridWeather([{ weather: null }])).toBe("Clear");
    expect(formatGridWeather("Rain Showers")).toBe("Rain Showers");
  });
});
