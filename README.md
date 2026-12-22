# Isoboard

The project WeatherFront has been renamed to IsoBoard, due to discovering another software project by the same name.

Isoboard is a terminal-based weather dashboard that displays current conditions, detailed forecasts, and animated radar imagery, powered by the National Weather Service (NWS) API. Built with Bun and OpenTUI.

![Isoboard Screenshot](screenshot.png)

## Prerequisites

- [Bun](https://bun.sh)
- [Chafa](https://hpjansson.org/chafa/) (optional, for radar fallback rendering)

## Quick Start

```
git clone https://github.com/fearlessgeek/isoboard.git
cd isoboard
bun install
bun start
```

## Installation

### Standalone Binary

```
bun build --compile --outfile isoboard src/main.tsx
./isoboard
```

### Development

```
bun dev
```

## Usage

Run the dashboard:

```
bun start
```

Auto-detect location via IP (default):

```
./isoboard
```

Use specific coordinates (both flags are required; `--lat 40.691 --long -112.001`,
`--lon`/`--lng`/`--longitude`, and the positional form `./isoboard 40.691 -112.001`
are accepted too):

```
./isoboard --lat=40.691 --long=-112.001
```

If the flags are missing or invalid, IsoBoard falls back to IP geolocation, so a
mistyped flag silently shows the location of your IP address instead. Invalid
flags now exit with an error instead of falling back.

Override the default auto-refresh interval in seconds (default: 300 = 5 minutes):

```
./isoboard --refresh=60
```

Keyboard shortcuts:

- `r` — manual refresh now
- `q` — quit

The refresh interval is shown in the top status bar.

## isoboardd (background daemon)

`isoboardd` runs in the background. It puts two icons in the system tray
(StatusNotifierItem on D-Bus, used by yami, Waybar, Polybar, XFCE, KDE and
other Wayland/X11 trays): a weather-condition icon and a separate temperature
icon. It also keeps a one-line weather status up to date for any status bar,
and sends a desktop notification for each new NWS weather alert (watches,
warnings, advisories).

```
bun start:daemon
```

Or use the build script (makes `./isoboard` and `./isoboardd`):

```
./build.sh
```

Or build only the daemon:

```
bun build --compile --outfile isoboardd src/daemon.ts
```

Options:

- `--lat=<deg> --long=<deg>` — fixed location (default: IP geolocation)
- `--refresh=<sec>` — update interval in seconds (default: 300)
- `--once` — update once and exit
- `--status` — print the current status line (for example `☀️ 72°F`)
- `--watch` — print the status line again each time it changes
- `--no-notify` — do not send alert notifications
- `--no-tray` — do not add a tray icon
- `-h`, `--help` — show help

The tray has two 16x16 pixel-art icons (also offered at 32x32): one for the
current weather condition and one showing the temperature (for example `19°`).
The tooltip shows the temperature, condition, humidity, wind, precipitation
chance, and active alerts on hosts that display StatusNotifierItem tooltips.
Some trays, including yami, never show tray tooltips; on those, right-click
the icon for a menu with the same current-condition details and an
"Open IsoBoard" entry. Clicking an icon opens IsoBoard in a terminal (tries
`xdg-terminal-exec`, `kitty`, `foot`, `x-terminal-emulator`, then
`xfce4-terminal`).

Text status bar setup (works with any bar, on Wayland or X11):

- Waybar: `"custom/isoboard": { "exec": "isoboardd --status", "interval": 30 }`
- Polybar: `[module/isoboard]` with `type = custom/script`, `exec = isoboardd --watch`, `tail = true`
- Yami: put a script in `~/.config/yami/scripts/weather` that runs `exec isoboardd --watch`, then add `x:weather` to the bar.
- Sway/i3 blocks or similar: run `isoboardd --watch` as the block command.

The status text is also written to `$XDG_RUNTIME_DIR/isoboardd/status`
(or `/tmp/isoboardd-<uid>/status` if `XDG_RUNTIME_DIR` is not set).

Seen alert IDs are saved in `$XDG_STATE_HOME/isoboardd/state.json`
(default `~/.local/state/isoboardd/state.json`) so an alert is not repeated
after a restart. Alert notifications try `notify-send` first and fall back to
`gdbus` and `dbus-send` when `notify-send` is not available or is broken.

## Image output and radar

- Radar uses the Kitty graphics protocol when running in a Kitty terminal.
- Otherwise it falls back to terminal symbols via Chafa if available.
- Multiplexers like tmux/screen may block image protocols; run outside them for native radar rendering.

If you find this project helpful, consider supporting its development at https://ko-fi.com/fearlessgeekmedia.
