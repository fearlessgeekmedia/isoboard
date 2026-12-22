import * as dbus from "dbus-next";
import { spawn } from "node:child_process";
import type { Alert } from "../api";
import {
  buildTemperaturePixmap,
  buildWeatherPixmap,
  scalePixmap,
  temperatureLabel,
  themedIconName,
  type TrayPixmap,
} from "./trayIcon";

const SNI_IFACE = "org.kde.StatusNotifierItem";
const ITEM_PATH = "/StatusNotifierItem";
const WEATHER_SERVICE = "org.kde.StatusNotifierItem-isoboardd";
const TEMP_SERVICE = "org.kde.StatusNotifierItem-isoboardd-temp";
const WATCHER_NAME = "org.kde.StatusNotifierWatcher";
const WATCHER_PATH = "/StatusNotifierWatcher";
const MENU_IFACE = "com.canonical.dbusmenu";
const MENU_PATH = "/MenuBar";

export interface TrayState {
  iconName: string;
  pixmaps: [number, number, Buffer][];
  title: string;
  tooltip: [string, [number, number, Buffer][], string, string];
  onActivate?: () => void;
}

export interface TrayStatus {
  temperatureF: number | null;
  weather: string;
  isDaytime?: boolean;
  humidity?: number | null;
  windSpeedMph?: number | null;
  windDirection?: string | null;
  precipChance?: number | null;
  alerts: Alert[];
}

export interface MenuEntry {
  id: number;
  label: string;
  enabled: boolean;
  separator?: boolean;
  open?: boolean;
}

function toPixmapArgs(pixmap: TrayPixmap): [number, number, Buffer] {
  return [pixmap.width, pixmap.height, pixmap.data];
}

function pixmapArgs(pixmap: TrayPixmap): [number, number, Buffer][] {
  return [toPixmapArgs(pixmap), toPixmapArgs(scalePixmap(pixmap, 2))];
}

function conditionDetails(status: TrayStatus): { temp: string; summary: string; description: string } {
  const temp = status.temperatureF !== null ? `${status.temperatureF}°F` : "N/A";
  const summaryParts: string[] = [];
  const details: string[] = [`${temp}, ${status.weather}`];
  if (status.humidity !== null && status.humidity !== undefined) {
    summaryParts.push(`Humidity ${status.humidity}%`);
    details.push(`Humidity: ${status.humidity}%`);
  }
  if (status.windSpeedMph !== null && status.windSpeedMph !== undefined) {
    const direction = status.windDirection ? ` ${status.windDirection}` : "";
    summaryParts.push(`Wind ${status.windSpeedMph} mph${direction}`);
    details.push(`Wind: ${status.windSpeedMph} mph${direction}`);
  }
  if (status.precipChance !== null && status.precipChance !== undefined) {
    summaryParts.push(`Precip ${status.precipChance}%`);
    details.push(`Precipitation chance: ${status.precipChance}%`);
  }
  const alertSummary =
    status.alerts.length > 0
      ? `${status.alerts.length} active alert${status.alerts.length > 1 ? "s" : ""}: ${status.alerts
          .map((a) => a.properties?.event ?? "Alert")
          .join(", ")}`
      : "No active alerts";
  details.push(alertSummary);
  const summary = [`${temp}, ${status.weather}`, ...summaryParts, status.alerts.length > 0 ? `${status.alerts.length} alert${status.alerts.length > 1 ? "s" : ""}` : "No alerts"].join(" · ");
  return { temp, summary, description: details.join("\n") };
}

/** Right-click / tray-popup menu rows with the current conditions. */
export function buildTrayMenu(status: TrayStatus): MenuEntry[] {
  const rows: MenuEntry[] = [{ id: 1, label: `${status.temperatureF !== null ? `${status.temperatureF}°F` : "N/A"}, ${status.weather}`, enabled: false }];
  if (status.humidity !== null && status.humidity !== undefined) {
    rows.push({ id: 2, label: `Humidity: ${status.humidity}%`, enabled: false });
  }
  if (status.windSpeedMph !== null && status.windSpeedMph !== undefined) {
    const direction = status.windDirection ? ` ${status.windDirection}` : "";
    rows.push({ id: 3, label: `Wind: ${status.windSpeedMph} mph${direction}`, enabled: false });
  }
  if (status.precipChance !== null && status.precipChance !== undefined) {
    rows.push({ id: 4, label: `Precipitation: ${status.precipChance}%`, enabled: false });
  }
  if (status.alerts.length > 0) {
    status.alerts.forEach((alert, idx) => {
      rows.push({ id: 10 + idx, label: `Alert: ${alert.properties?.event ?? "Weather Alert"}`, enabled: false });
    });
  } else {
    rows.push({ id: 5, label: "No active alerts", enabled: false });
  }
  rows.push({ id: 6, label: "", enabled: false, separator: true });
  rows.push({ id: 100, label: "Open IsoBoard", enabled: true, open: true });
  return rows;
}

export function buildWeatherItemState(status: TrayStatus, onActivate?: () => void): TrayState {
  const pixmap = buildWeatherPixmap(status.weather, status.isDaytime, status.alerts.length);
  const iconName = themedIconName(status.weather, status.isDaytime);
  const { summary, description } = conditionDetails(status);
  const pixmaps = pixmapArgs(pixmap);
  return {
    iconName,
    pixmaps,
    title: summary,
    tooltip: [iconName, pixmaps, `isoboard: ${summary}`, description],
    onActivate,
  };
}

export function buildTemperatureItemState(status: TrayStatus, onActivate?: () => void): TrayState {
  const pixmap = buildTemperaturePixmap(status.temperatureF);
  const { temp, summary, description } = conditionDetails(status);
  // Empty IconName: the temperature is drawn in IconPixmap, there is no theme icon for it.
  const pixmaps = pixmapArgs(pixmap);
  return {
    iconName: "",
    pixmaps,
    title: temp,
    tooltip: ["", pixmaps, `isoboard: ${summary}`, description],
    onActivate,
  };
}

class StatusNotifierItem extends dbus.interface.Interface {
  state: TrayState;

  constructor(state: TrayState) {
    super(SNI_IFACE);
    this.state = state;
  }

  get Category(): string {
    return "ApplicationStatus";
  }
  get Id(): string {
    return "isoboardd";
  }
  get Title(): string {
    return this.state.title;
  }
  get Status(): string {
    return "Active";
  }
  get WindowId(): number {
    return 0;
  }
  get ItemIsMenu(): boolean {
    return false;
  }
  get IconName(): string {
    return this.state.iconName;
  }
  get IconPixmap(): [number, number, Buffer][] {
    return this.state.pixmaps;
  }
  get OverlayIconName(): string {
    return "";
  }
  get OverlayIconPixmap(): [number, number, Buffer][] {
    return [];
  }
  get AttentionIconName(): string {
    return "";
  }
  get AttentionIconPixmap(): [number, number, Buffer][] {
    return [];
  }
  get AttentionMovieName(): string {
    return "";
  }
  get ToolTip(): [string, [number, number, Buffer][], string, string] {
    return this.state.tooltip;
  }
  get Menu(): string {
    return MENU_PATH;
  }

  Activate(_x: number, _y: number): void {
    this.state.onActivate?.();
  }
  SecondaryActivate(_x: number, _y: number): void {
    this.state.onActivate?.();
  }
  ContextMenu(_x: number, _y: number): void {}
  Scroll(_delta: number, _orientation: string): void {}

  NewTitle(): [] {
    return [];
  }
  NewIcon(): [] {
    return [];
  }
  NewAttentionIcon(): [] {
    return [];
  }
  NewOverlayIcon(): [] {
    return [];
  }
  NewToolTip(): [] {
    return [];
  }
  NewStatus(status: string): string {
    return status;
  }
}

StatusNotifierItem.configureMembers({
  properties: {
    Category: { signature: "s", access: "read" },
    Id: { signature: "s", access: "read" },
    Title: { signature: "s", access: "read" },
    Status: { signature: "s", access: "read" },
    WindowId: { signature: "i", access: "read" },
    ItemIsMenu: { signature: "b", access: "read" },
    IconName: { signature: "s", access: "read" },
    IconPixmap: { signature: "a(iiay)", access: "read" },
    OverlayIconName: { signature: "s", access: "read" },
    OverlayIconPixmap: { signature: "a(iiay)", access: "read" },
    AttentionIconName: { signature: "s", access: "read" },
    AttentionIconPixmap: { signature: "a(iiay)", access: "read" },
    AttentionMovieName: { signature: "s", access: "read" },
    ToolTip: { signature: "(sa(iiay)ss)", access: "read" },
    Menu: { signature: "o", access: "read" },
  },
  methods: {
    ContextMenu: { inSignature: "ii" },
    Activate: { inSignature: "ii" },
    SecondaryActivate: { inSignature: "ii" },
    Scroll: { inSignature: "is" },
  },
  signals: {
    NewTitle: { signature: "" },
    NewIcon: { signature: "" },
    NewAttentionIcon: { signature: "" },
    NewOverlayIcon: { signature: "" },
    NewToolTip: { signature: "" },
    NewStatus: { signature: "s" },
  },
});

export interface MenuState {
  entries: MenuEntry[];
  revision: number;
  onOpen?: () => void;
}

function entryProps(entry: MenuEntry): Record<string, dbus.Variant> {
  if (entry.separator) {
    return { type: new dbus.Variant("s", "separator"), visible: new dbus.Variant("b", true) };
  }
  return {
    label: new dbus.Variant("s", entry.label),
    enabled: new dbus.Variant("b", entry.enabled),
    visible: new dbus.Variant("b", true),
  };
}

class DBusMenu extends dbus.interface.Interface {
  state: MenuState;

  constructor(state: MenuState) {
    super(MENU_IFACE);
    this.state = state;
  }

  get Version(): number {
    return 3;
  }
  get TextDirection(): string {
    return "ltr";
  }
  get Status(): string {
    return "normal";
  }
  get IconThemePath(): string[] {
    return [];
  }

  GetLayout(_parentId: number, _recursionDepth: number, _propertyNames: string[]): [number, [number, Record<string, dbus.Variant>, dbus.Variant[]]] {
    const children = this.state.entries.map(
      (entry) => new dbus.Variant("(ia{sv}av)", [entry.id, entryProps(entry), [] as dbus.Variant[]]),
    );
    return [this.state.revision, [0, { "children-display": new dbus.Variant("s", "submenu") }, children]];
  }

  GetGroupProperties(_ids: number[], _propertyNames: string[]): [number, Record<string, dbus.Variant>][] {
    return this.state.entries.map((entry) => [entry.id, entryProps(entry)]);
  }

  GetProperty(id: number, name: string): dbus.Variant {
    const entry = this.state.entries.find((e) => e.id === id);
    if (!entry) return new dbus.Variant("s", "");
    return entryProps(entry)[name] ?? new dbus.Variant("s", "");
  }

  Event(id: number, eventId: string, _data: unknown, _timestamp: number): void {
    if (eventId !== "clicked") return;
    const entry = this.state.entries.find((e) => e.id === id);
    if (entry?.open) this.state.onOpen?.();
  }

  EventGroup(_events: unknown[]): number[] {
    return [];
  }

  AboutToShow(_id: number): boolean {
    return false;
  }

  AboutToShowGroup(_ids: number[]): [number[], number[]] {
    return [[], []];
  }

  LayoutUpdated(revision: number, parent: number): [number, number] {
    return [revision, parent];
  }

  ItemsPropertiesUpdated(_updated: unknown[], _removed: unknown[]): [] {
    return [];
  }

  ItemActivationRequested(_id: number, _timestamp: number): [] {
    return [];
  }
}

DBusMenu.configureMembers({
  properties: {
    Version: { signature: "u", access: "read" },
    TextDirection: { signature: "s", access: "read" },
    Status: { signature: "s", access: "read" },
    IconThemePath: { signature: "as", access: "read" },
  },
  methods: {
    GetLayout: { inSignature: "iias", outSignature: "u(ia{sv}av)" },
    GetGroupProperties: { inSignature: "aias", outSignature: "a(ia{sv})" },
    GetProperty: { inSignature: "is", outSignature: "v" },
    Event: { inSignature: "isvu", outSignature: "" },
    EventGroup: { inSignature: "a(isvu)", outSignature: "ai" },
    AboutToShow: { inSignature: "i", outSignature: "b" },
    AboutToShowGroup: { inSignature: "ai", outSignature: "aiai" },
  },
  signals: {
    LayoutUpdated: { signature: "ui" },
    ItemsPropertiesUpdated: { signature: "a(ia{sv})a(ias)" },
    ItemActivationRequested: { signature: "iu" },
  },
});

class TrayItem {
  private bus: dbus.MessageBus;
  private iface: StatusNotifierItem;
  private menuIface: DBusMenu;
  private serviceName: string;
  private registered = false;
  private log: (message: string) => void;

  private constructor(
    bus: dbus.MessageBus,
    iface: StatusNotifierItem,
    menuIface: DBusMenu,
    serviceName: string,
    log: (message: string) => void,
  ) {
    this.bus = bus;
    this.iface = iface;
    this.menuIface = menuIface;
    this.serviceName = serviceName;
    this.log = log;
  }

  static async create(serviceName: string, state: TrayState, menuState: MenuState, log: (message: string) => void): Promise<TrayItem> {
    const bus = dbus.sessionBus();
    const reply = await bus.requestName(serviceName, 0);
    if (reply !== dbus.RequestNameReply.PRIMARY_OWNER && reply !== dbus.RequestNameReply.ALREADY_OWNER) {
      bus.disconnect();
      throw new Error(`Tray name ${serviceName} is already in use`);
    }
    const iface = new StatusNotifierItem(state);
    const menuIface = new DBusMenu(menuState);
    bus.export(ITEM_PATH, iface);
    bus.export(MENU_PATH, menuIface);
    const item = new TrayItem(bus, iface, menuIface, serviceName, log);
    await item.register();
    return item;
  }

  async register(): Promise<void> {
    try {
      const watcher = await this.bus.getProxyObject(WATCHER_NAME, WATCHER_PATH);
      const watcherIface = watcher.getInterface(WATCHER_NAME);
      const registerFn = watcherIface.RegisterStatusNotifierItem;
      if (typeof registerFn !== "function") {
        throw new Error("StatusNotifierWatcher has no RegisterStatusNotifierItem method");
      }
      await registerFn.call(watcherIface, this.serviceName);
      this.registered = true;
    } catch (err) {
      this.registered = false;
      this.log(`Tray watcher registration failed for ${this.serviceName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  update(state: TrayState, entries: MenuEntry[]): void {
    this.iface.state = state;
    const revision = this.menuIface.state.revision + 1;
    this.menuIface.state.entries = entries;
    this.menuIface.state.revision = revision;
    try {
      dbus.interface.Interface.emitPropertiesChanged(
        this.iface,
        {
          Title: state.title,
          IconName: state.iconName,
          IconPixmap: state.pixmaps,
          ToolTip: state.tooltip,
        },
        [],
      );
      this.iface.NewIcon();
      this.iface.NewToolTip();
      this.menuIface.LayoutUpdated(revision, 0);
    } catch (err) {
      this.log(`Tray update failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!this.registered) {
      void this.register();
    }
  }

  close(): void {
    this.bus.disconnect();
  }
}

export class Tray {
  private weather: TrayItem | null = null;
  private temperature: TrayItem | null = null;
  private onActivate: () => void;
  private log: (message: string) => void;

  private constructor(onActivate: () => void, log: (message: string) => void) {
    this.onActivate = onActivate;
    this.log = log;
  }

  /** Connect both tray items (weather icon and temperature icon) to the session bus. */
  static async connect(onActivate: () => void, log: (message: string) => void): Promise<Tray> {
    const tray = new Tray(onActivate, log);
    const initialStatus: TrayStatus = { temperatureF: null, weather: "Clear", isDaytime: true, alerts: [] };
    const menuState: MenuState = { entries: buildTrayMenu(initialStatus), revision: 1, onOpen: onActivate };

    try {
      tray.weather = await TrayItem.create(WEATHER_SERVICE, buildWeatherItemState(initialStatus, onActivate), menuState, log);
    } catch (err) {
      log(`Weather tray item unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      tray.temperature = await TrayItem.create(TEMP_SERVICE, buildTemperatureItemState(initialStatus, onActivate), menuState, log);
    } catch (err) {
      log(`Temperature tray item unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!tray.weather && !tray.temperature) {
      throw new Error("Could not create any tray item");
    }
    return tray;
  }

  update(status: TrayStatus): void {
    const entries = buildTrayMenu(status);
    this.weather?.update(buildWeatherItemState(status, this.onActivate), entries);
    this.temperature?.update(buildTemperatureItemState(status, this.onActivate), entries);
  }

  close(): void {
    this.weather?.close();
    this.temperature?.close();
  }
}

/** Open the isoboard dashboard in a terminal. Tries a few common terminals. */
export function openDashboard(): void {
  const candidates: [string, string[]][] = [
    ["xdg-terminal-exec", ["isoboard"]],
    ["kitty", ["isoboard"]],
    ["foot", ["isoboard"]],
    ["x-terminal-exec", ["isoboard"]],
    ["x-terminal-emulator", ["-e", "isoboard"]],
    ["xfce4-terminal", ["-e", "isoboard"]],
  ];
  const tryNext = (idx: number) => {
    const candidate = candidates[idx];
    if (!candidate) return;
    const [command, args] = candidate;
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore" });
      child.on("error", () => tryNext(idx + 1));
      child.unref();
    } catch {
      tryNext(idx + 1);
    }
  };
  tryNext(0);
}
