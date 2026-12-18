"use client";

import {
  Activity,
  Bluetooth,
  Camera,
  ChevronRight,
  CircleGauge,
  Cpu,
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
import type { ObstacleState, SensorReading } from "@/types/hardware";
import { DEFAULT_PREFERENCES, type Preferences } from "@/types/preferences";

const navItems = [
  { label: "Dashboard", icon: CircleGauge },
  { label: "Hardware", icon: Cpu },
  { label: "Obstacles", icon: ShieldAlert },
  { label: "Navigation", icon: Navigation },
  { label: "AI Vision", icon: Camera },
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

function Dashboard({ reading, incoming, connected, bluetoothConnected, localWifiConnected, remoteWifiConnected, remoteWifiDeviceOnline, preferences, onConnect, onDisconnect, onSendCommand, events, supported, speak }: {
  reading: SensorReading | null;
  incoming: string[];
  connected: boolean;
  bluetoothConnected: boolean;
  localWifiConnected: boolean;
  remoteWifiConnected: boolean;
  remoteWifiDeviceOnline: boolean;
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

  const testVoice = () => speak("SAFETRIX voice alerts are enabled.");

  return (
    <>
      <section className="dashboard-grid">
        <article className="panel distance-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">FORWARD OBSTACLE</p><h2>Live distance</h2></div>
            <span className={`sensor-badge ${sensorAvailable ? "ok" : ""}`}>{connected || bluetoothConnected ? "ESP32 LIVE" : "NOT CONNECTED"}</span>
          </div>
          <div className="distance-layout">
            <div className="distance-ring" style={{ "--distance-color": presentation.color, "--signal": `${signalPercent * 3.6}deg` } as React.CSSProperties}>
              <div className="distance-inner">
                {distance !== null ? <><strong>{distance.toFixed(distance % 1 === 0 ? 0 : 1)}</strong><span>cm</span></> : <><strong>--</strong><span>cm</span></>}
              </div>
            </div>
            <div className="distance-status">
              <span className="status-dot" style={{ background: presentation.color }} />
              <div><strong style={{ color: presentation.color }}>{presentation.label}</strong><p>{presentation.detail}</p></div>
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
            <div className="status-row"><div><Wifi size={17} /><span>Wi-Fi</span></div><strong className={localWifiConnected || remoteWifiConnected ? "text-active" : ""}>{remoteWifiDeviceOnline ? "Remote online" : remoteWifiConnected ? "Relay connected" : localWifiConnected ? "Local connected" : "Disconnected"}</strong></div>
            <div className="status-row"><div><Activity size={17} /><span>Sensor</span></div><strong className={sensorAvailable ? "text-active" : ""}>{reading?.sensor === "no_echo" ? "NO_ECHO" : sensorAvailable ? "Available" : "Unavailable"}</strong></div>
            <div className="status-row"><div><Volume2 size={17} /><span>Buzzer</span></div><strong>{reading?.buzzer ?? "Unknown"}</strong></div>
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
            <button disabled={!connected && !bluetoothConnected} onClick={() => onSendCommand("START_MONITORING")}><Radio size={20} /><span>Start telemetry</span></button>
            <button disabled={!connected && !bluetoothConnected} onClick={() => onSendCommand("STOP_MONITORING")}><Activity size={20} /><span>Stop telemetry</span></button>
            <button onClick={() => speak("Voice alerts can be managed in Settings.")}><Volume2 size={20} /><span>{preferences.voiceEnabled ? "Voice enabled" : "Voice muted"}</span></button>
            <button onClick={testVoice}><Mic size={20} /><span>Test voice</span></button>
            <button disabled={!connected && !bluetoothConnected} onClick={() => onSendCommand("BUZZER_TEST")}><ShieldAlert size={20} /><span>Test buzzer</span></button>
            <button disabled={!connected && !bluetoothConnected} onClick={() => onSendCommand("BUZZER_OFF")}><Volume2 size={20} /><span>Stop test</span></button>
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
        {supported === false && <div className="browser-note">Web Serial requires Chrome or Edge on HTTPS or localhost. A mobile browser may not support serial connections.</div>}
      </section>
    </>
  );
}

export default function Home() {
  const serial = useSerial();
  const bluetooth = useBluetooth();
  const localWifi = useLocalWifi();
  const remoteWifi = useRemoteWifi();
  const gps = useGeolocation();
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

  const reading = serial.connected
    ? serial.reading
    : bluetooth.connected
      ? bluetooth.reading
      : localWifi.connected
        ? localWifi.reading
        : remoteWifi.deviceOnline
          ? remoteWifi.reading
          : null;
  const serialError = serial.error ?? bluetooth.error;
  const connected = serial.connected;
  const bluetoothConnected = bluetooth.connected;
  const localWifiConnected = localWifi.connected;
  const anyDeviceConnected = connected || bluetoothConnected || localWifiConnected || remoteWifi.relayConnected;
  const state = obstacleState(reading?.distanceCm ?? null, reading?.sensor === "available", preferences);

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
    if (serial.connected) {
      void serial.sendCommand(command);
    } else if (bluetooth.connected) {
      void bluetooth.sendCommand(command);
    } else if (localWifi.connected) {
      void localWifi.sendCommand(command);
    } else if (remoteWifi.relayConnected) {
      void remoteWifi.sendCommand(command);
    }
  }, [bluetooth, localWifi, remoteWifi, serial]);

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
    if (bluetooth.connected) bluetooth.disconnect();
    else void serial.connect();
  };
  const handleDisconnect = () => {
    if (serial.connected) void serial.disconnect();
    if (bluetooth.connected) bluetooth.disconnect();
    if (localWifi.connected) localWifi.disconnect();
    if (remoteWifi.relayConnected) remoteWifi.disconnect();
  };

  const historyPoints = useMemo(() => history, [history]);
  const pageHeadings: Record<string, string> = {
    Dashboard: "Good afternoon",
    Hardware: "Hardware",
    Obstacles: "Obstacle monitoring",
    Navigation: "Navigation",
    "AI Vision": "AI Vision",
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
          <button className={anyDeviceConnected ? "connection-pill connected" : "connection-pill"} onClick={anyDeviceConnected ? handleDisconnect : handleConnect}>
            {anyDeviceConnected ? <Wifi size={17} /> : <Usb size={17} />}
            <span>{connected ? "USB Connected" : bluetoothConnected ? "Bluetooth Connected" : localWifiConnected ? "Wi-Fi Connected" : remoteWifi.deviceOnline ? "ESP32 Online" : remoteWifi.relayConnected ? "Wi-Fi Relay Connected" : "Connect ESP32"}</span>
          </button>
        </header>

        {serialError && <div className="alert-banner" role="alert"><ShieldAlert size={18} /><span>{serialError}</span></div>}
        {preferencesError && <div className="alert-banner" role="alert"><ShieldAlert size={18} /><span>{preferencesError}</span></div>}

        {activeTab === "Dashboard" ? (
          <Dashboard
            reading={reading}
            incoming={connected ? serial.incoming : bluetooth.incoming}
            connected={connected}
            bluetoothConnected={bluetoothConnected}
            localWifiConnected={localWifiConnected}
            remoteWifiConnected={remoteWifi.relayConnected}
            remoteWifiDeviceOnline={remoteWifi.deviceOnline}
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
            serialError={serial.error}
            onSerialConnect={() => void serial.connect()}
            onSerialDisconnect={() => void serial.disconnect()}
            bluetoothSupported={bluetooth.supported}
            bluetoothConnected={bluetooth.connected}
            bluetoothDeviceName={bluetooth.deviceName}
            bluetoothAuthorizedDeviceAvailable={bluetooth.authorizedDeviceAvailable}
            incoming={connected ? serial.incoming : bluetooth.incoming}
            bluetoothError={bluetooth.error}
            onBluetoothConnect={() => void bluetooth.connect()}
            onBluetoothReconnectAuthorized={() => void bluetooth.reconnectAuthorizedDevice()}
            onBluetoothDisconnect={bluetooth.disconnect}
            localWifiUrl={localWifi.baseUrl}
            onLocalWifiUrlChange={localWifi.setBaseUrl}
            localWifiConnected={localWifi.connected}
            localWifiError={localWifi.error}
            onLocalWifiConnect={(url) => void localWifi.connect(url)}
            onLocalWifiDisconnect={localWifi.disconnect}
            remoteWifiToken={remoteWifi.token}
            remoteWifiConnected={remoteWifi.relayConnected}
            remoteWifiDeviceOnline={remoteWifi.deviceOnline}
            remoteWifiError={remoteWifi.error}
            onRemoteWifiConnect={(token) => void remoteWifi.connect(token)}
            onRemoteWifiDisconnect={remoteWifi.disconnect}
            reading={reading}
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
