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
import { useEffect, useMemo, useState } from "react";
import { useSerial } from "@/hooks/useSerial";
import type { ObstacleState } from "@/types/hardware";

const navItems = [
  { label: "Dashboard", icon: CircleGauge, active: true },
  { label: "Hardware", icon: Cpu },
  { label: "Obstacles", icon: ShieldAlert },
  { label: "Navigation", icon: Navigation },
  { label: "AI Vision", icon: Camera },
  { label: "Assistant", icon: Mic },
  { label: "Settings", icon: Settings },
];

function obstacleState(distance: number | null, sensorAvailable: boolean): ObstacleState {
  if (!sensorAvailable || distance === null) return "unavailable";
  if (distance <= 30) return "critical";
  if (distance < 80) return "warning";
  if (distance <= 150) return "caution";
  return "safe";
}

const statePresentation: Record<ObstacleState, { label: string; detail: string; color: string }> = {
  safe: { label: "SAFE MONITORING", detail: "Above 150 cm", color: "#32d6d0" },
  caution: { label: "CAUTION", detail: "80–150 cm", color: "#f6c768" },
  warning: { label: "WARNING", detail: "30–79 cm", color: "#ff9f43" },
  critical: { label: "CRITICAL", detail: "30 cm or less", color: "#ff5c72" },
  unavailable: { label: "SENSOR UNAVAILABLE", detail: "No valid reading", color: "#8892a6" },
};

export default function Home() {
  const serial = useSerial();
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [events, setEvents] = useState<Array<{ time: string; state: ObstacleState; distance: number }>>([]);

  const distance = serial.reading?.distanceCm ?? null;
  const sensorAvailable = serial.reading?.sensor === "available";
  const state = obstacleState(distance, sensorAvailable);
  const presentation = statePresentation[state];

  useEffect(() => {
    if (!serial.reading || serial.reading.sensor !== "available" || serial.reading.distanceCm === null) return;
    const currentState = obstacleState(serial.reading.distanceCm, true);
    if (currentState === "safe" || currentState === "caution") return;
    const timer = window.setTimeout(() => {
      setEvents((current) => {
        const latest = current[0];
        if (latest?.state === currentState) return current;
        return [
          { time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), state: currentState, distance: serial.reading!.distanceCm! },
          ...current,
        ].slice(0, 5);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [serial.reading]);

  const signalPercent = useMemo(() => {
    if (distance === null) return 0;
    return Math.max(4, Math.min(100, (distance / 200) * 100));
  }, [distance]);

  const testVoice = () => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance("SAFETRIX voice alerts are enabled."));
  };

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark"><ShieldAlert size={22} /></div>
          <div>
            <strong>SAFETRIX</strong>
            <span>SMART GLASSES</span>
          </div>
        </div>
        <nav>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button className={item.active ? "nav-item active" : "nav-item"} key={item.label}>
                <Icon size={19} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="prototype-note">
          <Radio size={16} />
          <div><strong>Experimental prototype</strong><span>Not a mobility safety guarantee</span></div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">CONTROL CENTRE</p>
            <h1>Good afternoon</h1>
          </div>
          <button className={serial.connected ? "connection-pill connected" : "connection-pill"} onClick={serial.connected ? serial.disconnect : serial.connect}>
            {serial.connected ? <Wifi size={17} /> : <Usb size={17} />}
            <span>{serial.connected ? "ESP32 Connected" : "Connect ESP32"}</span>
          </button>
        </header>

        {serial.error && <div className="alert-banner" role="alert"><ShieldAlert size={18} /><span>{serial.error}</span></div>}

        <section className="dashboard-grid">
          <article className="panel distance-panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">FORWARD OBSTACLE</p>
                <h2>Live distance</h2>
              </div>
              <span className={`sensor-badge ${sensorAvailable ? "ok" : ""}`}>
                {serial.connected ? "ESP32 LIVE" : "NOT CONNECTED"}
              </span>
            </div>

            <div className="distance-layout">
              <div className="distance-ring" style={{ "--distance-color": presentation.color, "--signal": `${signalPercent * 3.6}deg` } as React.CSSProperties}>
                <div className="distance-inner">
                  {distance !== null ? (
                    <>
                      <strong>{distance.toFixed(distance % 1 === 0 ? 0 : 1)}</strong>
                      <span>cm</span>
                    </>
                  ) : (
                    <>
                      <strong>--</strong>
                      <span>cm</span>
                    </>
                  )}
                </div>
              </div>
              <div className="distance-status">
                <span className="status-dot" style={{ background: presentation.color }} />
                <div>
                  <strong style={{ color: presentation.color }}>{presentation.label}</strong>
                  <p>{presentation.detail}</p>
                </div>
              </div>
            </div>

            <div className="threshold-track" aria-label="Distance threshold visualization">
              <span className="threshold critical" />
              <span className="threshold warning" />
              <span className="threshold caution" />
              <span className="threshold safe" />
            </div>
            <div className="threshold-labels"><span>0</span><span>30</span><span>80</span><span>150+</span></div>
          </article>

          <article className="panel hardware-panel">
            <div className="panel-heading">
              <div><p className="eyebrow">HARDWARE</p><h2>ESP32 status</h2></div>
              <Cpu size={20} />
            </div>
            <div className="status-list">
              <div className="status-row"><div><Usb size={17} /><span>USB Serial</span></div><strong className={serial.connected ? "text-active" : ""}>{serial.connected ? "Connected" : "Disconnected"}</strong></div>
              <div className="status-row"><div><Bluetooth size={17} /><span>Bluetooth</span></div><strong>Available</strong></div>
              <div className="status-row"><div><Activity size={17} /><span>Sensor</span></div><strong className={sensorAvailable ? "text-active" : ""}>{serial.reading?.sensor === "no_echo" ? "NO_ECHO" : sensorAvailable ? "Available" : "Unavailable"}</strong></div>
              <div className="status-row"><div><Volume2 size={17} /><span>Buzzer</span></div><strong>{serial.reading?.buzzer === "unknown" ? "Unknown" : serial.reading?.buzzer ?? "Unknown"}</strong></div>
            </div>
            <button className="primary-action" onClick={serial.connected ? serial.disconnect : serial.connect}>
              {serial.connected ? <Unplug size={18} /> : <Usb size={18} />}
              {serial.connected ? "Disconnect ESP32" : "Connect ESP32"}
              <ChevronRight size={18} />
            </button>
          </article>

          <article className="panel quick-panel">
            <div className="panel-heading"><div><p className="eyebrow">QUICK CONTROLS</p><h2>Actions</h2></div></div>
            <div className="quick-grid">
              <button disabled={!serial.connected} onClick={() => void serial.sendCommand("START_MONITORING")}><Radio size={20} /><span>Start monitoring</span></button>
              <button disabled={!serial.connected} onClick={() => void serial.sendCommand("STOP_MONITORING")}><Activity size={20} /><span>Stop monitoring</span></button>
              <button onClick={() => setVoiceEnabled((enabled) => !enabled)}><Volume2 size={20} /><span>{voiceEnabled ? "Mute voice" : "Enable voice"}</span></button>
              <button onClick={testVoice}><Mic size={20} /><span>Test voice</span></button>
              <button disabled={!serial.connected} onClick={() => void serial.sendCommand("BUZZER_TEST")}><ShieldAlert size={20} /><span>Test buzzer</span></button>
              <button disabled={!serial.connected} onClick={() => void serial.sendCommand("BUZZER_OFF")}><Volume2 size={20} /><span>Buzzer off</span></button>
            </div>
          </article>

          <article className="panel activity-panel">
            <div className="panel-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Obstacle events</h2></div></div>
            {events.length === 0 ? (
              <div className="empty-state"><ShieldAlert size={22} /><span>No warning events detected</span></div>
            ) : (
              <div className="event-list">
                {events.map((event, index) => (
                  <div className="event-row" key={`${event.time}-${index}`}>
                    <span style={{ background: statePresentation[event.state].color }} />
                    <div><strong>{statePresentation[event.state].label}</strong><small>{event.time}</small></div>
                    <b>{event.distance} cm</b>
                  </div>
                ))}
              </div>
            )}
          </article>
        </section>

        <section className="panel serial-panel">
          <div className="panel-heading"><div><p className="eyebrow">USB SERIAL</p><h2>Incoming data</h2></div><span>115200 baud</span></div>
          <div className="serial-log" aria-live="polite">
            {serial.incoming.length ? serial.incoming.map((line, index) => <code key={`${line}-${index}`}>{line}</code>) : <code>Waiting for ESP32 data…</code>}
          </div>
          <p className="serial-help">Preferred format: <code>{`{"distance_cm":45.2,"sensor":"ok","buzzer":"on"}`}</code></p>
        </section>

        {serial.supported === false && (
          <div className="browser-note">Web Serial requires Chrome or Edge on HTTPS or localhost. A mobile browser may not support serial connections.</div>
        )}
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          return <button className={item.active ? "active" : ""} key={item.label} aria-label={item.label}><Icon size={20} /><span>{item.label}</span></button>;
        })}
      </nav>
    </div>
  );
}
