"use client";

import {
  Activity,
  Bluetooth,
  Camera,
  ChevronRight,
  CircleGauge,
  Cpu,
  Eye,
  Mic,
  Navigation,
  Radio,
  Settings,
  ShieldAlert,
  Unplug,
  Usb,
  Volume2,
  Wifi,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FeaturePages, { type DistancePoint } from "@/components/feature-pages";
import { useBluetooth } from "@/hooks/useBluetooth";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useSerial } from "@/hooks/useSerial";
import { useLocalWifi, useRemoteWifi } from "@/hooks/useWifi";
import { useMqttWifi } from "@/hooks/useMqttWifi";
import { ConnectionManager, type TransportId } from "@/lib/hardware/connection-manager";
import type { ObstacleState, SensorReading } from "@/types/hardware";
import { DEFAULT_PREFERENCES, type Preferences } from "@/types/preferences";

const navItems = [
  { label: "Dashboard", icon: CircleGauge },
  { label: "Hardware", icon: Cpu },
  { label: "Wi-Fi Setup", icon: Wifi },
  { label: "Obstacles", icon: ShieldAlert },
  { label: "Navigation", icon: Navigation },
  { label: "AI Vision", icon: Camera },
  { label: "Product", icon: Eye },
  { label: "Assistant", icon: Mic },
  { label: "Settings", icon: Settings },
];

function obstacleState(distance: number | null, sensorAvailable: boolean, preferences: Preferences): ObstacleState {
  if (!sensorAvailable || distance === null) return "unavailable";
  if (distance <= preferences.criticalCm) return "critical";
  if (distance < preferences.warningCm) return "warning";
  if (distance <= preferences.cautionCm) return "caution";
  return "safe";
}

const statePresentation: Record<ObstacleState, { label: string; detail: string; color: string }> = {
  safe: { label: "SAFE MONITORING", detail: "Beyond caution threshold", color: "#32d6d0" },
  caution: { label: "CAUTION", detail: "Approaching configured range", color: "#f6c768" },
  warning: { label: "WARNING", detail: "Obstacle nearby", color: "#ff9f43" },
  critical: { label: "CRITICAL", detail: "Obstacle very close", color: "#ff5c72" },
  unavailable: { label: "SENSOR UNAVAILABLE", detail: "No valid reading", color: "#8892a6" },
};

function Dashboard({ reading, incoming, connected, bluetoothConnected, localWifiConnected, remoteWifiConnected, remoteWifiDeviceOnline, mqttWifiConnected, activeTransport, connectionUptime, preferences, onConnect, onDisconnect, onSendCommand, events, supported, speak }: {
  reading: SensorReading | null;
  incoming: string[];
  connected: boolean;
  bluetoothConnected: boolean;
  localWifiConnected: boolean;
  remoteWifiConnected: boolean;
  remoteWifiDeviceOnline: boolean;
  mqttWifiConnected: boolean;
  activeTransport: TransportId | null;
  connectionUptime: string;
  preferences: Preferences;
  onConnect: () => void;
  onDisconnect: () => void;
  onSendCommand: (command: string) => void;
  events: Array<{ time: string; state: ObstacleState; distance: number }>;
  supported: boolean | null;
  speak: (text: string) => void;
}) {
  const distance = reading?.distanceCm ?? null;
  const sensorAvailable = reading?.sensor === "available";
  const state = obstacleState(distance, sensorAvailable, preferences);
  const presentation = statePresentation[state];
  const signalPercent = distance === null ? 0 : Math.max(4, Math.min(100, (distance / 200) * 100));
  const activeSource = activeTransport === "usb" ? "USB Serial" : activeTransport === "bluetooth" ? "Bluetooth LE" : activeTransport === "wifi" ? "Wi-Fi" : "None";

  const testVoice = () => speak("SAFETRIX voice alerts are enabled.");

  return (
    <>
      <section className="dashboard-grid">
        <article className="panel distance-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">FORWARD OBSTACLE</p><h2>Live distance</h2></div>
            <span className={`sensor-badge ${activeTransport ? "ok" : ""}`}>{activeTransport ? "ESP32 ACTIVE" : "NOT CONNECTED"}</span>
          </div>
          <div className="distance-layout">
            <div className="distance-ring" style={{ "--distance-color": presentation.color, "--signal": `${signalPercent * 3.6}deg` } as React.CSSProperties}>
              <div className="distance-inner">
                {distance !== null ? <><strong>{distance.toFixed(distance % 1 === 0 ? 0 : 1)}</strong><span>cm</span></> : <><strong>--</strong><span>cm</span></>}
              </div>
            </div>
            <div className="distance-status">
              <span className="status-dot" style={{ background: presentation.color }} />
              <div><strong style={{ color: presentation.color }}>{presentation.label}</strong><p>{reading?.deviceStatus ?? presentation.detail}</p></div>
            </div>
          </div>
          <div className="threshold-track" aria-label="Distance threshold visualization">
            <span className="threshold critical" /><span className="threshold warning" /><span className="threshold caution" /><span className="threshold safe" />
          </div>
          <div className="threshold-labels"><span>0</span><span>{preferences.criticalCm}</span><span>{preferences.warningCm}</span><span>{preferences.cautionCm}+</span></div>
        </article>

        <article className="panel hardware-panel">
          <div className="panel-heading"><div><p className="eyebrow">HARDWARE</p><h2>ESP32 status</h2></div><Cpu size={20} /></div>
          <div className="status-list">
            <div className="status-row"><div><Usb size={17} /><span>USB Serial</span></div><strong className={connected ? "text-active" : ""}>{connected ? "Connected" : "Disconnected"}</strong></div>
            <div className="status-row"><div><Bluetooth size={17} /><span>Bluetooth LE</span></div><strong className={bluetoothConnected ? "text-active" : ""}>{bluetoothConnected ? "Connected" : "Disconnected"}</strong></div>
            <div className="status-row"><div><Wifi size={17} /><span>Wi-Fi</span></div><strong className={activeTransport === "wifi" ? "text-active" : ""}>{mqttWifiConnected ? "Secure MQTT" : remoteWifiDeviceOnline ? "Remote online" : remoteWifiConnected ? "Relay connected" : localWifiConnected ? "Local connected" : "Disconnected"}</strong></div>
            <div className="status-row"><div><Radio size={17} /><span>Active source</span></div><strong className="text-active">{activeSource}</strong></div>
            <div className="status-row"><div><Activity size={17} /><span>Connection uptime</span></div><strong>{activeTransport ? connectionUptime : "—"}</strong></div>
            <div className="status-row"><div><Activity size={17} /><span>Sensor</span></div><strong className={sensorAvailable ? "text-active" : ""}>{reading?.sensor === "no_echo" ? "NO_ECHO" : sensorAvailable ? reading.deviceStatus ?? "Available" : "Unavailable"}</strong></div>
            <div className="status-row"><div><Volume2 size={17} /><span>Buzzer</span></div><strong>{reading?.buzzer ?? "Unknown"}</strong></div>
            <div className="status-row"><div><Activity size={17} /><span>Last reading</span></div><strong>{reading ? new Date(reading.receivedAt).toLocaleTimeString() : "—"}</strong></div>
          </div>
          <button className="primary-action" onClick={connected || bluetoothConnected ? onDisconnect : onConnect}>
            {connected || bluetoothConnected ? <Unplug size={18} /> : <Usb size={18} />}
            {connected || bluetoothConnected ? "Disconnect ESP32" : "Connect ESP32"}
            <ChevronRight size={18} />
          </button>
        </article>

        <article className="panel quick-panel">
          <div className="panel-heading"><div><p className="eyebrow">QUICK CONTROLS</p><h2>Actions</h2></div></div>
          <div className="quick-grid">
            <button disabled={!activeTransport} onClick={() => onSendCommand("START_MONITORING")}><Radio size={20} /><span>Start telemetry</span></button>
            <button disabled={!activeTransport} onClick={() => onSendCommand("STOP_MONITORING")}><Activity size={20} /><span>Stop telemetry</span></button>
            <button onClick={() => speak("Voice alerts can be managed in Settings.")}><Volume2 size={20} /><span>{preferences.voiceEnabled ? "Voice enabled" : "Voice muted"}</span></button>
            <button onClick={testVoice}><Mic size={20} /><span>Test voice</span></button>
            <button disabled={!activeTransport} onClick={() => onSendCommand("BUZZER_TEST")}><ShieldAlert size={20} /><span>Test buzzer</span></button>
            <button disabled={!activeTransport} onClick={() => onSendCommand("BUZZER_OFF")}><Volume2 size={20} /><span>Stop test</span></button>
          </div>
        </article>

        <article className="panel activity-panel">
          <div className="panel-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Obstacle events</h2></div></div>
          {events.length === 0 ? <div className="empty-state"><ShieldAlert size={22} /><span>No warning events detected</span></div> : (
            <div className="event-list">{events.map((event, index) => (
              <div className="event-row" key={`${event.time}-${index}`}><span style={{ background: statePresentation[event.state].color }} /><div><strong>{statePresentation[event.state].label}</strong><small>{event.time}</small></div><b>{event.distance} cm</b></div>
            ))}</div>
          )}
        </article>
      </section>
      <section className="panel serial-panel">
        <div className="panel-heading"><div><p className="eyebrow">LIVE SENSOR FEED</p><h2>Most recent readings</h2></div><span>115200 baud</span></div>
        <div className="serial-log" aria-live="polite">{incoming.length ? incoming.map((line, index) => <code key={`${line}-${index}`}>{line}</code>) : <code>Waiting for ESP32 data…</code>}</div>
        <p className="serial-help">Preferred format: <code>{`{"distance_cm":45.2,"sensor":"ok","buzzer":"on"}`}</code></p>
        {supported === false && <div className="browser-note">Web Serial requires desktop Chrome or Edge on HTTPS or localhost. Android Chrome does not support Web Serial; use BLE or Wi-Fi there.</div>}
      </section>
    </>
  );
}

export default function Home() {
  const serial = useSerial();
  const bluetooth = useBluetooth();
  const localWifi = useLocalWifi();
  const remoteWifi = useRemoteWifi();
  const mqttWifi = useMqttWifi();
  const gps = useGeolocation();
  const connectLocalWifi = localWifi.connect;
  const disconnectLocalWifi = localWifi.disconnect;
  const sendLocalWifiCommand = localWifi.sendCommand;
  const connectRemoteWifi = remoteWifi.connect;
  const disconnectRemoteWifi = remoteWifi.disconnect;
  const sendRemoteWifiCommand = remoteWifi.sendCommand;
  const connectMqttWifi = mqttWifi.connect;
  const disconnectMqttWifi = mqttWifi.disconnect;
  const sendMqttWifiCommand = mqttWifi.sendCommand;
  const [connectionManager] = useState(() => new ConnectionManager());
  const [activeTransport, setActiveTransport] = useState<TransportId | null>(null);
  const [managedReading, setManagedReading] = useState<SensorReading | null>(null);
  const [connectionStartedAt, setConnectionStartedAt] = useState<number | null>(null);
  const [uptimeNow, setUptimeNow] = useState(0);
  const [connectionMenuOpen, setConnectionMenuOpen] = useState(false);
  const wifiTargetRef = useRef<{ mode: "local" | "remote" | "mqtt"; value: string }>({ mode: "local", value: "" });
  const [wifiTargetMode, setWifiTargetMode] = useState<"local" | "remote" | "mqtt">("local");
  const mqttSettingsRef = useRef(mqttWifi.settings);
  const [activeTab, setActiveTab] = useState("Dashboard");
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [preferencesError, setPreferencesError] = useState<string | null>(null);
  const [history, setHistory] = useState<DistancePoint[]>([]);
  const [events, setEvents] = useState<Array<{ time: string; state: ObstacleState; distance: number }>>([]);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [lastInstruction, setLastInstruction] = useState("");
  const lastAlertState = useRef<ObstacleState>("unavailable");
  const hasAnnouncedGps = useRef(false);

  useEffect(() => {
    connectionManager.register("usb", {
      connect: serial.connect,
      disconnect: serial.disconnect,
      sendCommand: serial.sendCommand,
    });
    connectionManager.register("bluetooth", {
      connect: bluetooth.connect,
      disconnect: bluetooth.disconnect,
      sendCommand: bluetooth.sendCommand,
    });
    connectionManager.register("wifi", {
      connect: () => wifiTargetRef.current.mode === "local"
        ? connectLocalWifi(wifiTargetRef.current.value)
        : wifiTargetRef.current.mode === "remote"
          ? connectRemoteWifi(wifiTargetRef.current.value)
          : connectMqttWifi(mqttSettingsRef.current),
      disconnect: () => {
        disconnectLocalWifi();
        disconnectRemoteWifi();
        disconnectMqttWifi();
      },
      sendCommand: (command) => wifiTargetRef.current.mode === "local"
        ? sendLocalWifiCommand(command)
        : wifiTargetRef.current.mode === "remote"
          ? sendRemoteWifiCommand(command)
          : sendMqttWifiCommand(command),
    });
  }, [bluetooth.connect, bluetooth.disconnect, bluetooth.sendCommand, connectLocalWifi, connectMqttWifi, connectRemoteWifi, connectionManager, disconnectLocalWifi, disconnectMqttWifi, disconnectRemoteWifi, sendLocalWifiCommand, sendMqttWifiCommand, sendRemoteWifiCommand, serial.connect, serial.disconnect, serial.sendCommand]);

  useEffect(() => {
    const unsubscribeConnection = connectionManager.onConnectionChange((transport) => {
      setActiveTransport(transport);
      const now = Date.now();
      setConnectionStartedAt(transport ? now : null);
      if (transport) setUptimeNow(now);
      setManagedReading(null);
    });
    const unsubscribeReading = connectionManager.onDistanceUpdate(setManagedReading);
    return () => {
      unsubscribeConnection();
      unsubscribeReading();
    };
  }, [connectionManager]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem("safetrix-preferences");
        if (saved) setPreferences({ ...DEFAULT_PREFERENCES, ...JSON.parse(saved) as Partial<Preferences> });
        setPreferencesLoaded(true);
      } catch {
        setPreferences(DEFAULT_PREFERENCES);
        setPreferencesError("Could not load saved preferences. Changes may not persist in this browser.");
        setPreferencesLoaded(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!preferencesLoaded) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem("safetrix-preferences", JSON.stringify(preferences));
        setPreferencesError(null);
      } catch {
        setPreferencesError("Could not save preferences. They will be lost when this page closes.");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [preferences, preferencesLoaded]);

  const sourceReading = activeTransport === "usb"
    ? serial.reading
    : activeTransport === "bluetooth"
      ? bluetooth.reading
      : activeTransport === "wifi"
        ? wifiTargetMode === "local" ? localWifi.reading : wifiTargetMode === "remote" ? remoteWifi.reading : mqttWifi.reading
        : null;
  const reading = managedReading;
  const serialError = serial.error ?? bluetooth.error;
  const dashboardWifiError = wifiTargetMode === "local"
    ? localWifi.error
    : wifiTargetMode === "remote"
      ? remoteWifi.error
      : mqttWifi.error;
  const connectionError = serialError ?? (activeTab === "Dashboard" ? dashboardWifiError : null);
  const connected = serial.connected;
  const bluetoothConnected = bluetooth.connected;
  const localWifiConnected = localWifi.connected;
  const anyDeviceConnected = activeTransport !== null;
  const state = obstacleState(reading?.distanceCm ?? null, reading?.sensor === "available", preferences);

  useEffect(() => {
    connectionManager.publishReading(sourceReading);
  }, [connectionManager, sourceReading]);

  useEffect(() => {
    if (activeTransport === "usb" && !serial.connected) connectionManager.reportConnection("usb", false);
    if (activeTransport === "bluetooth" && !bluetooth.connected) connectionManager.reportConnection("bluetooth", false);
    const wifiConnected = wifiTargetMode === "local"
      ? localWifi.connected
      : wifiTargetMode === "remote"
        ? remoteWifi.relayConnected
        : mqttWifi.connected;
    if (activeTransport === "wifi" && !wifiConnected) connectionManager.reportConnection("wifi", false);
    if (!activeTransport && wifiConnected) connectionManager.reportConnection("wifi", true);
  }, [activeTransport, bluetooth.connected, connectionManager, localWifi.connected, mqttWifi.connected, remoteWifi.relayConnected, serial.connected, wifiTargetMode]);

  useEffect(() => {
    if (!activeTransport || !connectionStartedAt) return;
    const timer = window.setInterval(() => setUptimeNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeTransport, connectionStartedAt]);

  const speak = useCallback((text: string) => {
    if (!preferences.voiceEnabled || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = preferences.language;
    utterance.rate = preferences.speechRate;
    utterance.volume = preferences.speechVolume;
    window.speechSynthesis.speak(utterance);
  }, [preferences]);

  useEffect(() => {
    if (!gps.position || hasAnnouncedGps.current) return;
    hasAnnouncedGps.current = true;
    speak("GPS location acquired.");
  }, [gps.position, speak]);

  useEffect(() => {
    if (!preferences.voiceEnabled && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [preferences.voiceEnabled]);

  const handleSendCommand = useCallback((command: string) => {
    void connectionManager.sendCommand(command);
  }, [connectionManager]);

  useEffect(() => {
    if (!reading) return;
    const timer = window.setTimeout(() => {
      if (reading.sensor === "available" && reading.distanceCm !== null) {
        setHistory((current) => [...current, { receivedAt: reading.receivedAt, distanceCm: reading.distanceCm! }].slice(-100));
      }
      if ((state === "warning" || state === "critical") && lastAlertState.current !== state && reading.distanceCm !== null) {
        setEvents((current) => [{
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          state,
          distance: reading.distanceCm!,
        }, ...current].slice(0, 8));
      }
      if ((state === "warning" || state === "critical") && lastAlertState.current !== state) {
        speak(state === "critical" ? "Critical. Obstacle very close." : "Warning. Obstacle nearby.");
      }
      lastAlertState.current = state;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [reading, speak, state]);

  const updatePreferences = useCallback((changes: Partial<Preferences>) => {
    setPreferences((current) => ({ ...current, ...changes }));
  }, []);

  const handleConnect = () => {
    if (activeTransport) void connectionManager.disconnect();
    else setConnectionMenuOpen((open) => !open);
  };
  const handleDisconnect = () => void connectionManager.disconnect();
  const connectWifi = (mode: "local" | "remote", value: string) => {
    wifiTargetRef.current = { mode, value };
    setWifiTargetMode(mode);
    void connectionManager.connect("wifi");
  };
  const connectMqtt = () => {
    mqttSettingsRef.current = mqttWifi.settings;
    wifiTargetRef.current = { mode: "mqtt", value: "" };
    setWifiTargetMode("mqtt");
    void connectionManager.connect("wifi");
  };
  const connectionUptime = connectionStartedAt
    ? `${Math.floor((uptimeNow - connectionStartedAt) / 60000)}m ${Math.floor(((uptimeNow - connectionStartedAt) % 60000) / 1000)}s`
    : "—";

  const historyPoints = useMemo(() => history, [history]);
  const pageHeadings: Record<string, string> = {
    Dashboard: "Good afternoon",
    Hardware: "Hardware",
    "Wi-Fi Setup": "Wi-Fi Setup",
    Obstacles: "Obstacle monitoring",
    Navigation: "Navigation",
    "AI Vision": "AI Vision",
    Product: "SAFETRIX 3D product concept",
    Assistant: "Voice assistant",
    Settings: "Settings",
  };

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand"><div className="brand-mark"><ShieldAlert size={22} /></div><div><strong>SAFETRIX</strong><span>SMART GLASSES</span></div></div>
        <nav>
          {navItems.map((item) => {
            const Icon = item.icon;
            return <button className={activeTab === item.label ? "nav-item active" : "nav-item"} key={item.label} onClick={() => setActiveTab(item.label)} aria-current={activeTab === item.label ? "page" : undefined}><Icon size={19} /><span>{item.label}</span></button>;
          })}
        </nav>
        <div className="prototype-note"><Radio size={16} /><div><strong>Experimental prototype</strong><span>Not a mobility safety guarantee</span></div></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">CONTROL CENTRE</p><h1>{pageHeadings[activeTab] ?? activeTab}</h1></div>
          <div className="connection-picker">
            <button
              className={anyDeviceConnected ? "connection-pill connected" : "connection-pill"}
              onClick={anyDeviceConnected ? handleDisconnect : handleConnect}
              aria-expanded={connectionMenuOpen}
              aria-haspopup="menu"
            >
              {activeTransport === "wifi" ? <Wifi size={17} /> : activeTransport === "bluetooth" ? <Bluetooth size={17} /> : <Usb size={17} />}
              <span>{activeTransport === "usb" ? "USB Connected" : activeTransport === "bluetooth" ? "Bluetooth Connected" : activeTransport === "wifi" ? wifiTargetMode === "mqtt" ? "Secure MQTT Connected" : remoteWifi.deviceOnline ? "Wi-Fi Device Online" : remoteWifi.relayConnected ? "Wi-Fi Relay Connected" : "Local Wi-Fi Connected" : "Select connection"}</span>
            </button>
            {connectionMenuOpen && !activeTransport && (
              <div className="connection-menu" role="menu" aria-label="Connection options">
                <button role="menuitem" onClick={() => { setConnectionMenuOpen(false); void connectionManager.connect("usb"); }}><Usb size={18} /><span><strong>USB Serial</strong><small>Direct wired connection</small></span></button>
                <button role="menuitem" onClick={() => { setConnectionMenuOpen(false); void connectionManager.connect("bluetooth"); }}><Bluetooth size={18} /><span><strong>Bluetooth LE</strong><small>Pair with SAFETRIX-ESP32</small></span></button>
                <button role="menuitem" onClick={() => {
                  setConnectionMenuOpen(false);
                  if (localWifi.baseUrl) connectWifi("local", localWifi.baseUrl);
                  else setActiveTab("Hardware");
                }}><Wifi size={18} /><span><strong>Wi-Fi</strong><small>{localWifi.baseUrl ? "Connect saved ESP32 address" : "Configure local or remote Wi-Fi"}</small></span></button>
              </div>
            )}
          </div>
        </header>

        {connectionError && <div className="alert-banner" role="alert"><ShieldAlert size={18} /><span>{connectionError}</span></div>}
        {preferencesError && <div className="alert-banner" role="alert"><ShieldAlert size={18} /><span>{preferencesError}</span></div>}

        {activeTab === "Dashboard" ? (
          <Dashboard
            reading={reading}
            incoming={activeTransport === "usb" ? serial.incoming : activeTransport === "bluetooth" ? bluetooth.incoming : []}
            connected={connected}
            bluetoothConnected={bluetoothConnected}
            localWifiConnected={localWifiConnected}
            remoteWifiConnected={remoteWifi.relayConnected}
            remoteWifiDeviceOnline={remoteWifi.deviceOnline}
            mqttWifiConnected={mqttWifi.connected}
            activeTransport={activeTransport}
            connectionUptime={connectionUptime}
            preferences={preferences}
            onConnect={handleConnect}
            onDisconnect={handleDisconnect}
            onSendCommand={handleSendCommand}
            events={events}
            supported={serial.supported}
            speak={speak}
          />
        ) : (
          <FeaturePages
            activeTab={activeTab}
            serialSupported={serial.supported}
            serialConnected={serial.connected}
            serialPortDetails={serial.portDetails}
            serialError={serial.error}
            onSerialConnect={() => void connectionManager.connect("usb")}
            onSerialReconnect={() => void connectionManager.connect("usb", serial.reconnect)}
            onSerialDisconnect={() => void connectionManager.disconnect("usb")}
            bluetoothSupported={bluetooth.supported}
            bluetoothConnected={bluetooth.connected}
            bluetoothDeviceName={bluetooth.deviceName}
            bluetoothAuthorizedDeviceAvailable={bluetooth.authorizedDeviceAvailable}
            wifiProvisioning={bluetooth.wifiProvisioning}
            onWifiProvision={bluetooth.provisionWifi}
            incoming={activeTransport === "usb" ? serial.incoming : activeTransport === "bluetooth" ? bluetooth.incoming : []}
            bluetoothError={bluetooth.error}
            onBluetoothConnect={() => void connectionManager.connect("bluetooth")}
            onBluetoothReconnectAuthorized={() => void connectionManager.connect("bluetooth", bluetooth.reconnectAuthorizedDevice)}
            onBluetoothDisconnect={() => void connectionManager.disconnect("bluetooth")}
            localWifiUrl={localWifi.baseUrl}
            localWifiDeviceIp={localWifi.deviceIp}
            onLocalWifiUrlChange={localWifi.setBaseUrl}
            localWifiConnected={localWifi.connected}
            localWifiError={localWifi.error}
            onLocalWifiConnect={(url) => connectWifi("local", url)}
            onLocalWifiDisconnect={() => void connectionManager.disconnect("wifi")}
            remoteWifiToken={remoteWifi.token}
            remoteWifiConnected={remoteWifi.relayConnected}
            remoteWifiDeviceOnline={remoteWifi.deviceOnline}
            remoteWifiError={remoteWifi.error}
            onRemoteWifiConnect={(token) => connectWifi("remote", token)}
            onRemoteWifiDisconnect={() => void connectionManager.disconnect("wifi")}
            mqttSettings={mqttWifi.settings}
            onMqttSettingsChange={mqttWifi.updateSettings}
            mqttWifiConnected={mqttWifi.connected}
            mqttWifiError={mqttWifi.error}
            onMqttWifiConnect={connectMqtt}
            onMqttWifiDisconnect={() => void connectionManager.disconnect("wifi")}
            reading={reading}
            activeTransport={activeTransport}
            onSendCommand={handleSendCommand}
            history={historyPoints}
            preferences={preferences}
            onPreferencesChange={updatePreferences}
            position={gps.position}
            gpsWatching={gps.watching}
            gpsError={gps.error}
            onStartGps={gps.start}
            onStopGps={gps.stop}
            speak={speak}
            capturedImage={capturedImage}
            onCaptureImage={setCapturedImage}
            lastInstruction={lastInstruction}
            onInstructionChange={setLastInstruction}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return <button className={activeTab === item.label ? "active" : ""} key={item.label} onClick={() => setActiveTab(item.label)} aria-label={item.label} aria-current={activeTab === item.label ? "page" : undefined}><Icon size={19} /><span>{item.label}</span></button>;
        })}
      </nav>
    </div>
  );
}
