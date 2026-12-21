"use client";

import {
  AlertTriangle,
  Bluetooth,
  Camera,
  CheckCircle2,
  CircleHelp,
  Compass,
  Crosshair,
  ImagePlus,
  MapPin,
  Mic,
  Navigation,
  Radio,
  Search,
  Settings2,
  ShieldAlert,
  Square,
  Usb,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import Image from "next/image";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Position } from "@/hooks/useGeolocation";
import type { MqttSettings } from "@/hooks/useMqttWifi";
import type { WifiProvisioningState } from "@/hooks/useBluetooth";
import type { SensorReading } from "@/types/hardware";
import type { TransportId } from "@/lib/hardware/connection-manager";
import type { Preferences } from "@/types/preferences";
import { DEFAULT_PREFERENCES } from "@/types/preferences";

export interface DistancePoint {
  receivedAt: number;
  distanceCm: number;
}

interface Destination {
  name: string;
  latitude: number;
  longitude: number;
}

interface RouteStep {
  instruction: string;
  distanceM: number;
  durationS: number;
  coordinateIndex: number;
}

interface WalkingRoute {
  distanceM: number;
  durationS: number;
  coordinates: number[][];
  steps: RouteStep[];
}

export interface FeaturePagesProps {
  activeTab: string;
  serialSupported: boolean | null;
  serialConnected: boolean;
  serialPortDetails: string;
  serialError: string | null;
  onSerialConnect: () => void;
  onSerialReconnect: () => void;
  onSerialDisconnect: () => void;
  bluetoothSupported: boolean | null;
  bluetoothConnected: boolean;
  bluetoothDeviceName: string;
  bluetoothAuthorizedDeviceAvailable: boolean;
  wifiProvisioning: WifiProvisioningState;
  onWifiProvision: (ssid: string, password: string) => Promise<boolean>;
  incoming: string[];
  bluetoothError: string | null;
  onBluetoothConnect: () => void;
  onBluetoothReconnectAuthorized: () => void;
  onBluetoothDisconnect: () => void;
  localWifiUrl: string;
  localWifiDeviceIp: string;
  onLocalWifiUrlChange: (value: string) => void;
  localWifiConnected: boolean;
  localWifiError: string | null;
  onLocalWifiConnect: (url: string) => void;
  onLocalWifiDisconnect: () => void;
  remoteWifiToken: string;
  remoteWifiConnected: boolean;
  remoteWifiDeviceOnline: boolean;
  remoteWifiError: string | null;
  onRemoteWifiConnect: (token: string) => void;
  onRemoteWifiDisconnect: () => void;
  mqttSettings: MqttSettings;
  onMqttSettingsChange: (changes: Partial<MqttSettings>) => void;
  mqttWifiConnected: boolean;
  mqttWifiError: string | null;
  onMqttWifiConnect: () => void;
  onMqttWifiDisconnect: () => void;
  reading: SensorReading | null;
  activeTransport: TransportId | null;
  onSendCommand: (command: string) => void;
  history: DistancePoint[];
  preferences: Preferences;
  onPreferencesChange: (changes: Partial<Preferences>) => void;
  position: Position | null;
  gpsWatching: boolean;
  gpsError: string | null;
  onStartGps: () => void;
  onStopGps: () => void;
  speak: (text: string) => void;
  capturedImage: string | null;
  onCaptureImage: (image: string | null) => void;
  lastInstruction: string;
  onInstructionChange: (instruction: string) => void;
}

function InfoMessage({ children, error = false }: { children: string; error?: boolean }) {
  return <div className={error ? "feature-message error" : "feature-message"} role={error ? "alert" : "status"}>{children}</div>;
}

function HardwarePage(props: FeaturePagesProps) {
  const [remoteTokenInput, setRemoteTokenInput] = useState(props.remoteWifiToken);
  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">DEVICE CONNECTION</p>
        <h2>Hardware</h2>
        <p>Connect directly from a supported browser. The ESP32 continues local obstacle detection even when this page is disconnected.</p>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card">
          <div className="feature-card-title"><Usb size={20} /><div><h3>USB Serial</h3><span>115200 baud · wired</span></div></div>
          <div className="feature-status"><span className={props.activeTransport === "usb" ? "state-indicator active" : "state-indicator"} />{props.activeTransport === "usb" ? `Active · ${props.serialPortDetails}` : "Available · not active"}</div>
          {props.serialSupported === false && <InfoMessage error>Web Serial needs desktop Chrome or Edge on HTTPS or localhost. Android Chrome does not support Web Serial; use BLE or Wi-Fi there.</InfoMessage>}
          {props.serialError && <InfoMessage error>{props.serialError}</InfoMessage>}
          <button className="feature-button primary" onClick={props.serialConnected ? props.onSerialDisconnect : props.onSerialConnect}>
            {props.serialConnected ? "Disconnect USB" : "Select USB Port"}
          </button>
          {!props.serialConnected && props.serialSupported && <button className="feature-button secondary" onClick={props.onSerialReconnect}>Reconnect authorized USB port</button>}
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><Bluetooth size={20} /><div><h3>Bluetooth LE</h3><span>SAFETRIX-ESP32</span></div></div>
          <div className="feature-status"><span className={props.activeTransport === "bluetooth" ? "state-indicator active" : "state-indicator"} />{props.activeTransport === "bluetooth" ? `Active · ${props.bluetoothDeviceName}` : "Available · not active"}</div>
          {props.bluetoothSupported === false && <InfoMessage error>Web Bluetooth is unavailable in this browser. It requires a supported browser and HTTPS.</InfoMessage>}
          {props.bluetoothError && <InfoMessage error>{props.bluetoothError}</InfoMessage>}
          <button className="feature-button secondary" onClick={props.bluetoothConnected ? props.onBluetoothDisconnect : props.onBluetoothConnect} disabled={props.bluetoothSupported === false}>
            {props.bluetoothConnected ? "Disconnect Bluetooth" : "Scan and select SAFETRIX-ESP32"}
          </button>
          {!props.bluetoothConnected && props.bluetoothAuthorizedDeviceAvailable && (
            <button className="feature-button secondary" onClick={props.onBluetoothReconnectAuthorized}>Reconnect browser-authorized device</button>
          )}
          <p className="feature-note">Pairing in your operating system does not grant website access or expose its connection status. Use Find once to authorize this site; supported browsers can then reconnect to that authorized device here.</p>
          <p className="feature-note">BLE requires firmware advertising the configured service and characteristic UUIDs. USB and BLE are not intended to be used simultaneously.</p>
        </article>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card">
          <div className="feature-card-title"><Wifi size={20} /><div><h3>Local Wi-Fi</h3><span>ESP32 at 192.168.4.1 · port 80</span></div></div>
          <div className="feature-status"><span className={props.activeTransport === "wifi" ? "state-indicator active" : "state-indicator"} />{props.activeTransport === "wifi" && props.localWifiConnected ? "Active · ESP32 reachable" : "Available · not active"}</div>
          <label className="field-label" htmlFor="local-wifi-address">ESP32 address</label>
          <input id="local-wifi-address" type="url" value={props.localWifiUrl} onChange={(event) => props.onLocalWifiUrlChange(event.target.value)} placeholder="http://192.168.4.1" />
          {props.localWifiDeviceIp && <p className="feature-note">ESP32 station IP: {props.localWifiDeviceIp}</p>}
          {props.localWifiError && <InfoMessage error>{props.localWifiError}</InfoMessage>}
          <button className="feature-button secondary" onClick={() => props.activeTransport === "wifi" && props.localWifiConnected ? props.onLocalWifiDisconnect() : props.onLocalWifiConnect(props.localWifiUrl)}>
            {props.activeTransport === "wifi" && props.localWifiConnected ? "Disconnect local Wi-Fi" : "Connect to local ESP32"}
          </button>
          <p className="feature-note">First join the SAFETRIX hotspot in Android Wi-Fi settings; enter its password there, not on this page. The dashboard reads http://192.168.4.1/distance (port 80). Approve Chrome&apos;s Local network access permission. The ESP32 must allow CORS for the website to read its response.</p>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><Wifi size={20} /><div><h3>Remote Wi-Fi relay</h3><span>ESP32 through internet · Upstash-backed</span></div></div>
          <div className="feature-status"><span className={props.activeTransport === "wifi" && props.remoteWifiConnected ? "state-indicator active" : "state-indicator"} />{props.activeTransport === "wifi" && props.remoteWifiDeviceOnline ? "Active · ESP32 online" : props.activeTransport === "wifi" && props.remoteWifiConnected ? "Active · waiting for ESP32" : "Available · not active"}</div>
          <label className="field-label" htmlFor="remote-wifi-token">Dashboard access key</label>
          <input id="remote-wifi-token" type="password" autoComplete="off" value={remoteTokenInput} onChange={(event) => setRemoteTokenInput(event.target.value)} placeholder="Enter your SAFETRIX web access key" />
          {props.remoteWifiError && <InfoMessage error>{props.remoteWifiError}</InfoMessage>}
          <button className="feature-button secondary" onClick={() => props.remoteWifiConnected ? props.onRemoteWifiDisconnect() : props.onRemoteWifiConnect(remoteTokenInput)}>
            {props.remoteWifiConnected ? "Disconnect remote relay" : "Connect remote relay"}
          </button>
          <p className="feature-note">Requires Vercel server environment keys and the matching device access key. The key is kept in this browser session only.</p>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><Wifi size={20} /><div><h3>MQTT over secure WebSocket</h3><span>Optional internet broker · WSS/TLS</span></div></div>
          <div className="feature-status"><span className={props.activeTransport === "wifi" && props.mqttWifiConnected ? "state-indicator active" : "state-indicator"} />{props.activeTransport === "wifi" && props.mqttWifiConnected ? "Active · secure broker" : "Available · not active"}</div>
          <label className="field-label" htmlFor="mqtt-wss-url">Broker WSS URL</label>
          <input id="mqtt-wss-url" type="url" value={props.mqttSettings.url} onChange={(event) => props.onMqttSettingsChange({ url: event.target.value })} placeholder="wss://broker.example.com:8084/mqtt" autoComplete="url" />
          <label className="field-label" htmlFor="mqtt-topic">Telemetry topic</label>
          <input id="mqtt-topic" value={props.mqttSettings.topic} onChange={(event) => props.onMqttSettingsChange({ topic: event.target.value })} maxLength={128} placeholder="safetrix/device" />
          <label className="field-label" htmlFor="mqtt-username">Broker username</label>
          <input id="mqtt-username" value={props.mqttSettings.username} onChange={(event) => props.onMqttSettingsChange({ username: event.target.value })} autoComplete="username" />
          <label className="field-label" htmlFor="mqtt-password">Broker password</label>
          <input id="mqtt-password" type="password" value={props.mqttSettings.password} onChange={(event) => props.onMqttSettingsChange({ password: event.target.value })} autoComplete="current-password" />
          {props.mqttWifiError && <InfoMessage error>{props.mqttWifiError}</InfoMessage>}
          <button className="feature-button secondary" onClick={props.activeTransport === "wifi" && props.mqttWifiConnected ? props.onMqttWifiDisconnect : props.onMqttWifiConnect}>
            {props.activeTransport === "wifi" && props.mqttWifiConnected ? "Disconnect secure MQTT" : "Connect secure MQTT"}
          </button>
          <p className="feature-note">Use broker WSS URL, username/password, and topic matching your private firmware MQTT settings. Credentials stay in this browser tab session. The broker must grant browser subscribe to the telemetry topic and publish to its /commands topic; firmware requires the broker CA and TLS credentials.</p>
        </article>
      </div>
      <article className="feature-card command-card">
        <div className="feature-card-title"><Radio size={20} /><div><h3>Hardware controls</h3><span>Commands are sent to the connected device</span></div></div>
        <div className="button-row">
          <button className="feature-button secondary" disabled={!props.activeTransport} onClick={() => props.onSendCommand("START_MONITORING")}>Start telemetry</button>
          <button className="feature-button secondary" disabled={!props.activeTransport} onClick={() => props.onSendCommand("STOP_MONITORING")}>Stop telemetry</button>
          <button className="feature-button secondary" disabled={!props.activeTransport} onClick={() => props.onSendCommand("BUZZER_TEST")}>Test buzzer</button>
          <button className="feature-button secondary" disabled={!props.activeTransport} onClick={() => props.onSendCommand("BUZZER_OFF")}>Stop test</button>
        </div>
        <p className="feature-note">Start/stop only control telemetry. The firmware keeps local obstacle detection and buzzer alerts active. Device messages appear in the Dashboard log.</p>
      </article>
    </section>
  );
}

function WifiSetupPage(props: FeaturePagesProps) {
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submitCredentials = async (event: FormEvent) => {
    event.preventDefault();
    if (!props.bluetoothConnected || submitting) return;
    setSubmitting(true);
    const submittedSsid = ssid;
    const submittedPassword = password;
    setSsid("");
    setPassword("");
    try {
      await props.onWifiProvision(submittedSsid, submittedPassword);
    } finally {
      setSubmitting(false);
    }
  };

  const statusLabel = {
    idle: "Not configured",
    connecting: "Connecting",
    connected: "Connected",
    failed: "Failed",
  }[props.wifiProvisioning.status];

  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">DEVICE NETWORK</p>
        <h2>Wi-Fi Setup</h2>
        <p>Configure the ESP32 over its secured Bluetooth connection. The browser does not save or log your Wi-Fi password; the ESP32 stores it locally.</p>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card">
          <div className="feature-card-title"><Bluetooth size={20} /><div><h3>Bluetooth setup link</h3><span>SAFETRIX-ESP32</span></div></div>
          <div className="feature-status">
            <span className={props.bluetoothConnected ? "state-indicator active" : "state-indicator"} />
            {props.bluetoothConnected ? `Connected · ${props.bluetoothDeviceName}` : "Bluetooth not connected"}
          </div>
          {props.bluetoothSupported === false && <InfoMessage error>Web Bluetooth is unavailable in this browser. Use a supported browser over HTTPS.</InfoMessage>}
          {props.bluetoothError && <InfoMessage error>{props.bluetoothError}</InfoMessage>}
          <button
            className="feature-button secondary"
            disabled={props.bluetoothSupported === false}
            onClick={props.bluetoothConnected ? props.onBluetoothDisconnect : props.onBluetoothConnect}
          >
            {props.bluetoothConnected ? "Disconnect Bluetooth" : "Connect ESP32"}
          </button>
          <p className="feature-note">If the operating system asks for the pairing passkey, read the current code from the ESP32&apos;s USB Serial Monitor at 115200 baud. Enter it only in the system Bluetooth prompt, never on this page.</p>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><Wifi size={20} /><div><h3>Wi-Fi status</h3><span>Provisioning result from the ESP32</span></div></div>
          <div className="feature-status">
            <span className={props.wifiProvisioning.status === "connected" ? "state-indicator active" : "state-indicator"} />
            {statusLabel}
          </div>
          {props.wifiProvisioning.ip && <p className="feature-note">ESP32 IP address: <strong>{props.wifiProvisioning.ip}</strong></p>}
          {props.wifiProvisioning.message && <InfoMessage error={props.wifiProvisioning.status === "failed"}>{props.wifiProvisioning.message}</InfoMessage>}
        </article>
      </div>
      <article className="feature-card">
        <div className="feature-card-title"><Wifi size={20} /><div><h3>Network credentials</h3><span>Send securely over the paired BLE connection</span></div></div>
        <form onSubmit={submitCredentials} autoComplete="off">
          <label className="field-label" htmlFor="wifi-setup-ssid">Wi-Fi name (SSID)</label>
          <input
            id="wifi-setup-ssid"
            value={ssid}
            onChange={(event) => setSsid(event.target.value)}
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            required
            disabled={!props.bluetoothConnected || submitting}
          />
          <label className="field-label" htmlFor="wifi-setup-password">Wi-Fi password</label>
          <input
            id="wifi-setup-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            maxLength={63}
            autoComplete="off"
            required
            disabled={!props.bluetoothConnected || submitting}
          />
          <button className="feature-button primary" type="submit" disabled={!props.bluetoothConnected || submitting}>
            {submitting ? "Sending settings…" : "Connect ESP32 to Wi-Fi"}
          </button>
        </form>
        <p className="feature-note">You can submit a different network at any time while Bluetooth is connected. Credentials are sent to the ESP32, stored in device NVS, and are not sent to the website or cloud relay.</p>
      </article>
    </section>
  );
}

function ObstaclesPage({ history, reading, preferences }: FeaturePagesProps) {
  const validPoints = history.filter((point) => point.distanceCm >= 0);
  const chartPoints = useMemo(() => {
    if (!validPoints.length) return "";
    const latest = validPoints.slice(-48);
    const maxValue = Math.max(preferences.cautionCm + 30, ...latest.map((point) => point.distanceCm));
    return latest
      .map((point, index) => {
        const x = latest.length <= 1 ? 0 : (index / (latest.length - 1)) * 100;
        const y = 100 - (Math.min(maxValue, point.distanceCm) / maxValue) * 100;
        return `${x},${y}`;
      })
      .join(" ");
  }, [preferences.cautionCm, validPoints]);
  const distance = reading?.sensor === "available" ? reading.distanceCm : null;
  const latestEvent = [...validPoints].reverse().find((point) => point.distanceCm <= preferences.warningCm);

  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">LOCAL SENSOR FEED</p>
        <h2>Obstacle monitoring</h2>
        <p>Immediate readings come from the ESP32 sensor. The single forward-facing ultrasonic sensor cannot determine whether a direction is safe.</p>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card obstacle-current">
          <p className="eyebrow">CURRENT DISTANCE</p>
          <div className="large-reading">{distance === null ? "--" : distance.toFixed(1)}<span>cm</span></div>
          <div className="feature-status">
            <span className={distance === null ? "state-indicator" : "state-indicator active"} />
            {distance === null ? (reading?.sensor === "no_echo" ? "Sensor reports NO_ECHO" : "Sensor unavailable") : "Valid sensor reading"}
          </div>
          <div className="mini-thresholds">
            <span>Critical ≤ {preferences.criticalCm} cm</span>
            <span>Warning ≤ {preferences.warningCm} cm</span>
            <span>Caution ≤ {preferences.cautionCm} cm</span>
          </div>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><ActivityIcon /><div><h3>Recent distance history</h3><span>Last {Math.min(validPoints.length, 48)} samples</span></div></div>
          <div className="distance-chart">
            {chartPoints ? (
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Recent obstacle distance history chart">
                <line x1="0" x2="100" y1="50" y2="50" className="chart-grid-line" />
                <polyline points={chartPoints} fill="none" className="chart-data-line" />
              </svg>
            ) : <div className="chart-empty">Connect the sensor to collect readings.</div>}
          </div>
          <div className="chart-scale"><span>Older</span><span>Recent</span></div>
        </article>
      </div>
      <article className="feature-card">
        <div className="feature-card-title"><ShieldAlert size={20} /><div><h3>Last close obstacle</h3><span>Only valid ultrasonic readings are listed</span></div></div>
        {latestEvent ? (
          <p className="event-detail">{latestEvent.distanceCm.toFixed(1)} cm · {new Date(latestEvent.receivedAt).toLocaleTimeString()}</p>
        ) : <InfoMessage>No close obstacle event in this session.</InfoMessage>}
        <p className="safety-notice"><AlertTriangle size={15} /> Prototype thresholds are configurable and are not validated mobility safety distances.</p>
      </article>
    </section>
  );
}

function ActivityIcon() {
  return <Crosshair size={20} />;
}

function haversineMeters(a: Position, b: { latitude: number; longitude: number }) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latDelta = radians(b.latitude - a.latitude);
  const lonDelta = radians(b.longitude - a.longitude);
  const value = Math.sin(latDelta / 2) ** 2
    + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(lonDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function NavigationPage(props: FeaturePagesProps) {
  const { position, onInstructionChange, speak } = props;
  const [query, setQuery] = useState("");
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [selected, setSelected] = useState<Destination | null>(null);
  const [route, setRoute] = useState<WalkingRoute | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const findDestination = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDestinations([]);
    setSelected(null);
    setRoute(null);
    try {
      const response = await fetch(`/api/navigation/search?q=${encodeURIComponent(query)}`);
      const result = (await response.json()) as { destinations?: Destination[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Destination search failed.");
      setDestinations(result.destinations ?? []);
      if (!result.destinations?.length) setError("No matching destinations found.");
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Destination search failed.");
    } finally {
      setBusy(false);
    }
  };

  const calculateRoute = async (destination: Destination) => {
    if (!position) {
      setError("Start GPS and allow location access before requesting a route.");
      return;
    }
    setSelected(destination);
    setBusy(true);
    setError(null);
    setRoute(null);
    try {
      const response = await fetch("/api/navigation/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: { latitude: position.latitude, longitude: position.longitude },
          destination: { latitude: destination.latitude, longitude: destination.longitude },
        }),
      });
      const result = (await response.json()) as WalkingRoute & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not calculate a walking route.");
      setRoute(result);
      setActiveStep(0);
      const firstStep = result.steps[0]?.instruction ?? "Walking route ready.";
      onInstructionChange(firstStep);
      speak(`Walking route ready. ${firstStep}`);
    } catch (routeError) {
      setError(routeError instanceof Error ? routeError.message : "Could not calculate a walking route.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!route || !position || route.steps.length < 2 || activeStep >= route.steps.length - 1) return;
    const nextStep = route.steps[activeStep + 1];
    const coordinate = route.coordinates[nextStep.coordinateIndex];
    if (!coordinate || coordinate.length < 2) return;
    const meters = haversineMeters(position, { latitude: coordinate[1], longitude: coordinate[0] });
    if (meters > 60) return;
    const timer = window.setTimeout(() => {
      setActiveStep((current) => Math.min(current + 1, route.steps.length - 1));
      onInstructionChange(nextStep.instruction);
      speak(`Upcoming direction. ${nextStep.instruction}`);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeStep, onInstructionChange, position, route, speak]);

  const repeatInstruction = () => {
    const instruction = route?.steps[activeStep]?.instruction;
    if (!instruction) return;
    onInstructionChange(instruction);
    speak(instruction);
  };

  const routeLine = useMemo(() => {
    if (!route?.coordinates.length) return "";
    const lons = route.coordinates.map((point) => point[0]);
    const lats = route.coordinates.map((point) => point[1]);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const lonSpan = maxLon - minLon || 1;
    const latSpan = maxLat - minLat || 1;
    return route.coordinates
      .filter((_, index) => index % Math.max(1, Math.floor(route.coordinates.length / 120)) === 0)
      .map(([lon, lat]) => `${((lon - minLon) / lonSpan) * 100},${100 - ((lat - minLat) / latSpan) * 100}`)
      .join(" ");
  }, [route]);

  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">GPS · WALKING ROUTES</p>
        <h2>Navigation</h2>
        <p>GPS navigation is separate from ultrasonic obstacle detection. Route guidance cannot assess hazards or whether a turn is safe.</p>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card">
          <div className="feature-card-title"><MapPin size={20} /><div><h3>Your location</h3><span>Permission required</span></div></div>
          {props.position ? (
            <div className="coordinate-readout">
              <strong>{props.position.latitude.toFixed(5)}, {props.position.longitude.toFixed(5)}</strong>
              <span>Accuracy ±{Math.round(props.position.accuracy)} m</span>
              <span>Speed {props.position.speed === null ? "Unavailable" : `${(props.position.speed * 3.6).toFixed(1)} km/h`}</span>
            </div>
          ) : <InfoMessage>Location has not been shared.</InfoMessage>}
          {props.gpsError && <InfoMessage error>{props.gpsError}</InfoMessage>}
          <button className="feature-button primary" onClick={props.gpsWatching ? props.onStopGps : props.onStartGps}>{props.gpsWatching ? "Stop GPS" : "Start GPS"}</button>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><Compass size={20} /><div><h3>Find a destination</h3><span>Search uses OpenStreetMap geocoding</span></div></div>
          <form className="destination-search" onSubmit={findDestination}>
            <label className="sr-only" htmlFor="destination-query">Destination</label>
            <input id="destination-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Address or place name" minLength={2} maxLength={160} required />
            <button type="submit" className="icon-button" disabled={busy} aria-label="Search destinations"><Search size={18} /></button>
          </form>
          {destinations.map((destination) => (
            <button className="destination-result" key={`${destination.latitude}:${destination.longitude}`} onClick={() => void calculateRoute(destination)}>
              <MapPin size={15} /><span>{destination.name}</span><Navigation size={15} />
            </button>
          ))}
          {error && <InfoMessage error>{error}</InfoMessage>}
        </article>
      </div>
      {route && selected && (
        <article className="feature-card route-card">
          <div className="feature-card-title"><Navigation size={20} /><div><h3>Walking route</h3><span>To {selected.name}</span></div></div>
          <div className="route-summary">
            <span>{(route.distanceM / 1000).toFixed(1)} km</span>
            <span>About {Math.round(route.durationS / 60)} min</span>
          </div>
          <div className="button-row">
            <button className="feature-button secondary" onClick={() => void calculateRoute(selected)}>Recalculate walking route</button>
            <button className="feature-button secondary" onClick={repeatInstruction}><Volume2 size={16} /> Repeat current direction</button>
          </div>
          {routeLine && <div className="route-preview" role="img" aria-label="Schematic route line, not a street map"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={routeLine} /></svg><span>Schematic route preview · not a map</span></div>}
          <ol className="turn-list">
            {route.steps.map((step, index) => (
              <li className={index === activeStep ? "current" : ""} key={`${index}-${step.instruction}`}>
                <span>{index + 1}</span><div><strong>{step.instruction}</strong><small>{Math.round(step.distanceM)} m</small></div>
              </li>
            ))}
          </ol>
        </article>
      )}
      {!route && !error && <InfoMessage>Enter a destination and start GPS to request a real walking route. Routing requires an ORS_API_KEY on the server.</InfoMessage>}
    </section>
  );
}

function VisionPage({ capturedImage, onCaptureImage }: FeaturePagesProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("Describe the visible scene and any readable signs.");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  useEffect(() => {
    if (videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
  }, [cameraOn]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), []);

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is not available in this browser or page context.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      setCameraOn(true);
    } catch (cameraError) {
      setError(cameraError instanceof Error ? cameraError.message : "Camera permission was denied.");
    }
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setError("Camera is not ready to capture a frame.");
      return;
    }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Could not prepare the captured image.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    onCaptureImage(canvas.toDataURL("image/jpeg", 0.78));
    setAnswer("");
    setError(null);
  };

  const describeImage = async () => {
    if (!capturedImage) {
      setError("Capture a still image before requesting a description.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, imageDataUrl: capturedImage }),
      });
      const result = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Image analysis failed.");
      setAnswer(result.answer ?? "");
    } catch (visionError) {
      setError(visionError instanceof Error ? visionError.message : "Image analysis failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">CAMERA · EXPLICIT CAPTURE</p>
        <h2>AI Vision</h2>
        <p>Camera frames stay in your browser until you explicitly capture and request analysis. AI can miss hazards and must not be used for immediate obstacle detection.</p>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card camera-card">
          <div className="feature-card-title"><Camera size={20} /><div><h3>Camera preview</h3><span>{cameraOn ? "Camera is active" : "Camera is off"}</span></div></div>
          <div className="camera-preview">
            {cameraOn ? <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview" /> : <div className="camera-placeholder"><ImagePlus size={32} /><span>Start the camera when ready</span></div>}
          </div>
          <div className="button-row">
            <button className="feature-button primary" onClick={cameraOn ? stopCamera : () => void startCamera()}>{cameraOn ? <><Square size={15} /> Stop camera</> : <><Camera size={15} /> Start camera</>}</button>
            <button className="feature-button secondary" onClick={captureFrame} disabled={!cameraOn}>Capture frame</button>
          </div>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><ImagePlus size={20} /><div><h3>Ask about a captured frame</h3><span>The image is sent only after you press Analyze</span></div></div>
          <label className="field-label" htmlFor="vision-question">Question about the image</label>
          <textarea id="vision-question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1000} rows={3} />
          {capturedImage ? <div className="captured-image"><Image src={capturedImage} width={640} height={480} unoptimized alt="Most recently captured camera frame" /><button className="icon-button" onClick={() => onCaptureImage(null)} aria-label="Discard captured image"><X size={16} /></button></div> : <InfoMessage>No image captured.</InfoMessage>}
          <button className="feature-button primary" onClick={() => void describeImage()} disabled={!capturedImage || busy}>{busy ? "Analyzing…" : "Analyze captured image"}</button>
          {error && <InfoMessage error>{error}</InfoMessage>}
          {answer && <div className="assistant-answer" aria-live="polite">{answer}</div>}
        </article>
      </div>
    </section>
  );
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal?: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
  resultIndex: number;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type AssistantModel = "google/gemini-2.5-pro" | "deepseek/deepseek-v4-flash";

const GEMINI_MODEL: AssistantModel = "google/gemini-2.5-pro";
const DEEPSEEK_MODEL: AssistantModel = "deepseek/deepseek-v4-flash";

function questionAfterWakePhrase(transcript: string): string | null {
  const match = /\bhey\s+(?:safetrix|safe\s+tricks|safety\s+tricks)\b/i.exec(transcript);
  return match ? transcript.slice(match.index + match[0].length).replace(/^[\s,.:;!?-]+/, "").trim() : null;
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

function AssistantPage(props: FeaturePagesProps) {
  const { capturedImage, lastInstruction, position, reading, speak } = props;
  const [question, setQuestion] = useState("");
  const [includeImage, setIncludeImage] = useState(false);
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [voiceMode, setVoiceMode] = useState<"off" | "wake" | "tap">("off");
  const [wakePrompt, setWakePrompt] = useState("Listening for “Hey SAFETRIX”.");
  const [model, setModel] = useState<AssistantModel>(DEEPSEEK_MODEL);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeEnabledRef = useRef(false);
  const awaitingQuestionRef = useRef(false);
  const spokenQuestionRef = useRef("");
  const busyRef = useRef(false);
  const responseTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const submitRef = useRef<(message: string) => void>(() => {});
  const startWakeRef = useRef<() => void>(() => {});

  const askMessage = useCallback(async (rawMessage: string) => {
    const message = rawMessage.trim();
    if (!message || busyRef.current) return;
    busyRef.current = true;
    awaitingQuestionRef.current = false;
    spokenQuestionRef.current = "";
    if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
    responseTimerRef.current = null;
    if (wakeEnabledRef.current) recognitionRef.current?.stop();
    setWakePrompt("Listening for “Hey SAFETRIX”.");
    setMessages((current) => [...current, { role: "user", text: message }]);
    setQuestion("");
    setBusy(true);
    setError(null);
    const sensorContext = reading?.sensor === "available" && reading.distanceCm !== null
      ? `Ultrasonic sensor reading: ${reading.distanceCm.toFixed(1)} cm`
      : `Ultrasonic sensor reading: unavailable${reading?.sensor === "no_echo" ? " (NO_ECHO)" : ""}`;
    const locationContext = position
      ? `GPS coordinates: ${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)} (accuracy ${Math.round(position.accuracy)} m)`
      : "GPS location: unavailable";
    const context = `${sensorContext}. ${locationContext}. Last navigation instruction: ${lastInstruction || "unavailable"}.`;
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          context,
          model: includeImage && capturedImage ? GEMINI_MODEL : model,
          imageDataUrl: includeImage ? capturedImage : undefined,
        }),
      });
      const result = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "The assistant could not answer.");
      const answer = result.answer ?? "";
      setMessages((current) => [...current, { role: "assistant", text: answer }]);
      speak(answer);
    } catch (assistantError) {
      setError(assistantError instanceof Error ? assistantError.message : "The assistant could not answer.");
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (wakeEnabledRef.current) {
        const resumeWakeAfterSpeech = () => {
          if (!wakeEnabledRef.current) return;
          const speech = "speechSynthesis" in window ? window.speechSynthesis : null;
          if (speech?.speaking || speech?.pending) {
            restartTimerRef.current = window.setTimeout(resumeWakeAfterSpeech, 300);
            return;
          }
          restartTimerRef.current = window.setTimeout(() => startWakeRef.current(), 400);
        };
        restartTimerRef.current = window.setTimeout(resumeWakeAfterSpeech, 300);
      }
    }
  }, [capturedImage, includeImage, lastInstruction, model, position, reading, speak]);

  useEffect(() => {
    submitRef.current = (message) => { void askMessage(message); };
  }, [askMessage]);

  const startWakeListening = useCallback(() => {
    if (!wakeEnabledRef.current || busyRef.current || recognitionRef.current) return;
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      wakeEnabledRef.current = false;
      setVoiceMode("off");
      setError("Wake-word listening is not available in this browser. Use tap-to-talk or type your question.");
      return;
    }

    const recognition = new Recognition();
    recognition.lang = props.preferences.language;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript?.trim();
        if (!transcript || result.isFinal === false) continue;

        let recognizedText = transcript;
        if (!awaitingQuestionRef.current) {
          const afterWakePhrase = questionAfterWakePhrase(transcript);
          if (afterWakePhrase === null) continue;
          awaitingQuestionRef.current = true;
          setWakePrompt("Wake phrase heard. Ask your question now.");
          recognizedText = afterWakePhrase;
        }

        if (!recognizedText) continue;
        spokenQuestionRef.current = `${spokenQuestionRef.current} ${recognizedText}`.trim();
        setQuestion(spokenQuestionRef.current);
        if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
        responseTimerRef.current = window.setTimeout(() => {
          const capturedQuestion = spokenQuestionRef.current.trim();
          if (!capturedQuestion) return;
          recognitionRef.current?.stop();
          submitRef.current(capturedQuestion);
        }, 1400);
      }
    };
    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      wakeEnabledRef.current = false;
      setVoiceMode("off");
      setError(`Speech recognition error: ${event.error}. Check microphone permission and try again.`);
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      if (wakeEnabledRef.current && !busyRef.current && responseTimerRef.current === null) {
        restartTimerRef.current = window.setTimeout(() => startWakeRef.current(), 400);
      } else if (!wakeEnabledRef.current) {
        setVoiceMode("off");
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setVoiceMode("wake");
    } catch (recognitionError) {
      recognitionRef.current = null;
      wakeEnabledRef.current = false;
      setVoiceMode("off");
      setError(recognitionError instanceof Error ? recognitionError.message : "Could not start wake-word listening.");
    }
  }, [props.preferences.language]);

  useEffect(() => {
    startWakeRef.current = startWakeListening;
  }, [startWakeListening]);

  const stopVoiceRecognition = () => {
    wakeEnabledRef.current = false;
    awaitingQuestionRef.current = false;
    spokenQuestionRef.current = "";
    if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    responseTimerRef.current = null;
    restartTimerRef.current = null;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.stop();
    setVoiceMode("off");
    setQuestion("");
  };

  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.visibilityState !== "hidden" || !wakeEnabledRef.current) return;
      wakeEnabledRef.current = false;
      awaitingQuestionRef.current = false;
      spokenQuestionRef.current = "";
      if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
      if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
      responseTimerRef.current = null;
      restartTimerRef.current = null;
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      recognition?.stop();
      setVoiceMode("off");
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => document.removeEventListener("visibilitychange", pauseWhenHidden);
  }, []);

  const toggleWakeListening = () => {
    if (wakeEnabledRef.current) {
      stopVoiceRecognition();
      return;
    }
    setError(null);
    wakeEnabledRef.current = true;
    awaitingQuestionRef.current = false;
    spokenQuestionRef.current = "";
    const previousRecognition = recognitionRef.current;
    if (previousRecognition) {
      recognitionRef.current = null;
      previousRecognition.stop();
      restartTimerRef.current = window.setTimeout(() => startWakeRef.current(), 250);
    } else {
      startWakeRef.current();
    }
  };

  const startTapListening = () => {
    if (voiceMode === "tap") {
      stopVoiceRecognition();
      return;
    }
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setError("Speech recognition is not available in this browser. You can type your question instead.");
      return;
    }
    setError(null);
    wakeEnabledRef.current = false;
    awaitingQuestionRef.current = false;
    if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    responseTimerRef.current = null;
    restartTimerRef.current = null;
    const previousRecognition = recognitionRef.current;
    recognitionRef.current = null;
    previousRecognition?.stop();

    const recognition = new Recognition();
    recognition.lang = props.preferences.language;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript;
      if (transcript) setQuestion(transcript.trim());
    };
    recognition.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted") {
        setError(`Speech recognition error: ${event.error}`);
      }
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setVoiceMode("off");
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setVoiceMode("tap");
    } catch (recognitionError) {
      recognitionRef.current = null;
      setVoiceMode("off");
      setError(recognitionError instanceof Error ? recognitionError.message : "Could not start speech input.");
    }
  };

  useEffect(() => () => {
    wakeEnabledRef.current = false;
    if (responseTimerRef.current !== null) window.clearTimeout(responseTimerRef.current);
    if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
    recognitionRef.current?.stop();
    recognitionRef.current = null;
  }, []);

  const ask = (event: FormEvent) => {
    event.preventDefault();
    submitRef.current(question);
  };

  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">VOICE · AI CHAT</p>
        <h2>Assistant</h2>
        <p>Say “Hey SAFETRIX” followed by a question, or use tap-to-talk. Replies are spoken using your selected browser audio output.</p>
      </div>
      <article className="feature-card assistant-card">
        <div className="assistant-context">
          <span><Radio size={15} />{props.reading?.sensor === "available" ? `${props.reading.distanceCm?.toFixed(1)} cm sensor reading` : "Sensor unavailable"}</span>
          <span><MapPin size={15} />{props.position ? "GPS shared" : "GPS not shared"}</span>
        </div>
        <label className="setting-row">
          <span>Assistant model</span>
          <select value={model} onChange={(event) => {
            const selectedModel = event.target.value;
            if (selectedModel === GEMINI_MODEL || selectedModel === DEEPSEEK_MODEL) setModel(selectedModel);
          }} disabled={busy}>
            <option value={DEEPSEEK_MODEL}>DeepSeek V4 Flash · faster</option>
            <option value={GEMINI_MODEL}>Gemini 2.5 Pro · vision</option>
          </select>
        </label>
        <div className="button-row">
          <button className={`feature-button ${voiceMode === "wake" ? "primary" : "secondary"}`} type="button" onClick={toggleWakeListening} aria-pressed={voiceMode === "wake"}>
            {voiceMode === "wake" ? <><Square size={15} /> Stop “Hey SAFETRIX”</> : <><Mic size={15} /> Enable “Hey SAFETRIX”</>}
          </button>
          {voiceMode === "wake" && <span className="voice-status">{busy ? "SAFETRIX is answering…" : wakePrompt}</span>}
        </div>
        {voiceMode === "tap" && <InfoMessage>Listening for your question. Speak now, then press Ask.</InfoMessage>}
        <InfoMessage>Wake listening works only while this page is open and active. Browser speech recognition may send audio to the browser provider for transcription; SAFETRIX does not store recordings. Spoken answers require Voice announcements to be enabled in Settings and headphones selected as your audio output. Mesh requests use your account credits and may be billed.</InfoMessage>
        <div className="chat-log" aria-live="polite">
          {messages.length === 0 ? <div className="chat-empty"><Mic size={24} /><span>Try asking “What is my current obstacle distance?”</span></div> : messages.map((message, index) => <div className={`chat-message ${message.role}`} key={`${message.role}-${index}`}><strong>{message.role === "user" ? "You" : "SAFETRIX"}</strong><p>{message.text}</p></div>)}
          {busy && <div className="chat-pending" role="status">Thinking…</div>}
        </div>
        <form className="assistant-form" onSubmit={ask}>
          <label className="sr-only" htmlFor="assistant-question">Ask SAFETRIX</label>
          <textarea id="assistant-question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask a question…" maxLength={2000} rows={2} />
          <button className={voiceMode === "tap" ? "icon-button listening" : "icon-button"} type="button" onClick={startTapListening} aria-label={voiceMode === "tap" ? "Stop speech input" : "Start tap-to-talk"} aria-pressed={voiceMode === "tap"} disabled={busy}><Mic size={18} /></button>
          <button className="feature-button primary" type="submit" disabled={busy || !question.trim()}>Ask</button>
        </form>
        {props.capturedImage && <label className="checkbox-row"><input type="checkbox" checked={includeImage} onChange={(event) => setIncludeImage(event.target.checked)} /> Include my last captured image with this question (uses Gemini 2.5 Pro)</label>}
        {!props.preferences.voiceEnabled && <InfoMessage>Turn on Voice announcements in Settings to hear assistant replies.</InfoMessage>}
        {error && <InfoMessage error>{error}</InfoMessage>}
      </article>
      <div className="feature-card safety-card"><CircleHelp size={17} /><span>AI may miss hazards and must not be treated as an emergency service or a substitute for established mobility aids.</span></div>
    </section>
  );
}

function SettingsPage({ preferences, onPreferencesChange }: FeaturePagesProps) {
  const invalidThresholds = !(preferences.criticalCm < preferences.warningCm && preferences.warningCm < preferences.cautionCm);
  const setNumber = (key: "criticalCm" | "warningCm" | "cautionCm", value: string) => {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 500) onPreferencesChange({ [key]: parsed });
  };
  return (
    <section className="feature-page">
      <div className="feature-intro">
        <p className="eyebrow">PERSONALIZE YOUR EXPERIENCE</p>
        <h2>Settings</h2>
        <p>Thresholds affect browser display and voice alerts only; the ESP32 buzzer thresholds remain set in firmware. These are prototype settings, not validated mobility safety distances.</p>
      </div>
      <div className="feature-card-grid two">
        <article className="feature-card">
          <div className="feature-card-title"><Settings2 size={20} /><div><h3>Obstacle thresholds</h3><span>Distance in centimetres</span></div></div>
          <label className="setting-row"><span>Critical at or below</span><input type="number" min="1" max="500" value={preferences.criticalCm} onChange={(event) => setNumber("criticalCm", event.target.value)} /></label>
          <label className="setting-row"><span>Warning at or below</span><input type="number" min="1" max="500" value={preferences.warningCm} onChange={(event) => setNumber("warningCm", event.target.value)} /></label>
          <label className="setting-row"><span>Caution at or below</span><input type="number" min="1" max="500" value={preferences.cautionCm} onChange={(event) => setNumber("cautionCm", event.target.value)} /></label>
          {invalidThresholds && <InfoMessage error>Set thresholds in increasing order: critical, warning, caution.</InfoMessage>}
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><Volume2 size={20} /><div><h3>Voice preferences</h3><span>Speech synthesis and recognition</span></div></div>
          <label className="setting-row"><span>Voice announcements</span><input type="checkbox" checked={preferences.voiceEnabled} onChange={(event) => onPreferencesChange({ voiceEnabled: event.target.checked })} /></label>
          <label className="setting-row"><span>Speech rate · {preferences.speechRate.toFixed(1)}</span><input type="range" min="0.6" max="1.5" step="0.1" value={preferences.speechRate} onChange={(event) => onPreferencesChange({ speechRate: Number(event.target.value) })} /></label>
          <label className="setting-row"><span>Speech volume · {Math.round(preferences.speechVolume * 100)}%</span><input type="range" min="0" max="1" step="0.1" value={preferences.speechVolume} onChange={(event) => onPreferencesChange({ speechVolume: Number(event.target.value) })} /></label>
          <label className="setting-row"><span>Preferred language</span><select value={preferences.language} onChange={(event) => onPreferencesChange({ language: event.target.value })}><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option><option value="es-ES">Spanish</option><option value="fr-FR">French</option></select></label>
        </article>
        <article className="feature-card">
          <div className="feature-card-title"><ShieldAlert size={20} /><div><h3>Emergency contact</h3><span>Uses your device&apos;s phone app</span></div></div>
          <label className="field-label" htmlFor="emergency-phone">Phone number</label>
          <input id="emergency-phone" type="tel" value={preferences.emergencyPhone} onChange={(event) => onPreferencesChange({ emergencyPhone: event.target.value })} placeholder="+1 555 0100" />
          {preferences.emergencyPhone ? <a className="feature-button secondary emergency-link" href={`tel:${encodeURIComponent(preferences.emergencyPhone)}`}>Call emergency contact</a> : <InfoMessage>Add a number to show the call shortcut.</InfoMessage>}
        </article>
        <article className="feature-card privacy-card">
          <div className="feature-card-title"><CheckCircle2 size={20} /><div><h3>Privacy & safety</h3><span>Important prototype limits</span></div></div>
          <ul>
            <li>Camera starts only after permission and is sent for analysis only when you request it.</li>
            <li>AI provider requests use a server-side API key; sensor alerts run locally.</li>
            <li>This experimental prototype is not a replacement for a white cane or other established mobility aid.</li>
          </ul>
          <button className="text-button" onClick={() => onPreferencesChange(DEFAULT_PREFERENCES)}>Reset preferences</button>
        </article>
      </div>
    </section>
  );
}

export default function FeaturePages(props: FeaturePagesProps) {
  if (props.activeTab === "Hardware") return <HardwarePage {...props} />;
  if (props.activeTab === "Wi-Fi Setup") return <WifiSetupPage {...props} />;
  if (props.activeTab === "Obstacles") return <ObstaclesPage {...props} />;
  if (props.activeTab === "Navigation") return <NavigationPage {...props} />;
  if (props.activeTab === "AI Vision") return <VisionPage {...props} />;
  if (props.activeTab === "Assistant") return <AssistantPage {...props} />;
  if (props.activeTab === "Settings") return <SettingsPage {...props} />;
  return null;
}
