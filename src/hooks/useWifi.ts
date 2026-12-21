"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseSensorLine } from "@/lib/hardware/parser";
import type { SensorReading } from "@/types/hardware";

function parseWifiReading(value: unknown): SensorReading | null {
  if (!value || typeof value !== "object") return null;
  const record = value as {
    distance_cm?: unknown;
    sensor?: unknown;
    buzzer?: unknown;
    received_at?: unknown;
  };
  const distance = record.distance_cm;
  const sensor = record.sensor;
  const buzzer = record.buzzer;
  const line = JSON.stringify({
    sensor,
    ...(typeof distance === "number" ? { distance_cm: distance } : {}),
    buzzer,
  });
  const parsed = parseSensorLine(line);
  if (!parsed) return null;
  return {
    ...parsed,
    transport: "wifi",
    receivedAt: typeof record.received_at === "number" ? record.received_at : parsed.receivedAt,
  };
}

function describeLocalWifiError(error: unknown) {
  const message = error instanceof Error ? error.message : "Could not read the local Wi-Fi device.";
  const normalized = message.toLowerCase();
  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror") ||
    normalized.includes("load failed") ||
    normalized.includes("permission")
  ) {
    return "Could not read http://192.168.4.1/distance. Confirm this phone is connected to SAFETRIX, allow blind-glasses.vercel.app under Chrome's Local network access site permission, and ensure the ESP32 response includes Access-Control-Allow-Origin: * and Access-Control-Allow-Private-Network: true.";
  }
  return message;
}

export function useLocalWifi() {
  const [baseUrl, setBaseUrlState] = useState("http://192.168.4.1");
  const [connected, setConnected] = useState(false);
  const [deviceIp, setDeviceIp] = useState("");
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);

  const poll = useCallback(async (url: string, signal?: AbortSignal) => {
    const localRequest = {
      cache: "no-store",
      signal,
      mode: "cors",
      targetAddressSpace: "local",
    } as RequestInit & { targetAddressSpace?: "local" };
    const distanceResponse = await fetch(`${url}/distance`, localRequest);
    if (distanceResponse.ok) {
      const result = await distanceResponse.json() as {
        distance?: unknown;
        status?: unknown;
      };
      if (typeof result.distance !== "number" || !Number.isFinite(result.distance)) {
        throw new Error("The ESP32 returned an invalid /distance response.");
      }
      if (typeof result.status !== "string" || !result.status.trim()) {
        throw new Error("The ESP32 /distance response is missing its status field.");
      }
      const sensorDetected =
        result.distance >= 0 &&
        !/(not detecting|unavailable|no echo)/i.test(result.status);
      const parsed = parseSensorLine(JSON.stringify({
        sensor: sensorDetected ? "ok" : "unavailable",
        ...(sensorDetected ? { distance_cm: result.distance } : {}),
      }));
      if (!parsed) throw new Error("The ESP32 returned an invalid sensor response.");
      setReading({
        ...parsed,
        transport: "wifi",
        raw: JSON.stringify(result),
        deviceStatus: result.status.trim(),
      });
      setConnected(true);
      return;
    }
    if (distanceResponse.status !== 404) {
      throw new Error(`ESP32 distance endpoint returned HTTP ${distanceResponse.status}.`);
    }

    const response = await fetch(`${url}/api/network`, localRequest);
    const result = (await response.json()) as {
      reading?: unknown;
      error?: string;
      ip?: unknown;
      station_connected?: unknown;
    };
    if (!response.ok) throw new Error(result.error ?? `Device returned HTTP ${response.status}.`);
    const parsed = parseWifiReading(result.reading);
    if (parsed) setReading(parsed);
    if (typeof result.ip === "string") setDeviceIp(result.ip);
    if (result.station_connected === false) {
      setConnected(false);
      throw new Error("ESP32 setup access point is available, but it is not connected to a Wi-Fi network.");
    }
    if (!parsed) throw new Error("The Wi-Fi device returned an invalid sensor response.");
    setConnected(true);
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem("safetrix-local-wifi-url");
        if (active && saved) setBaseUrlState(saved);
      } catch {
        if (active) setError("This browser does not allow access to saved Wi-Fi device settings.");
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !baseUrl) return;
    const controller = new AbortController();
    let polling = false;
    const run = async () => {
      if (polling) return;
      polling = true;
      try {
        await poll(baseUrl, controller.signal);
        setError(null);
      } catch (pollError) {
        if (controller.signal.aborted) return;
        setConnected(false);
        setError(describeLocalWifiError(pollError));
      } finally {
        polling = false;
      }
    };
    void run();
    const interval = window.setInterval(() => void run(), 500);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [baseUrl, enabled, poll]);

  const connect = useCallback(async (input: string) => {
    setError(null);
    let url: URL;
    try {
      url = new URL(input.trim());
    } catch {
      setError("Enter the ESP32 address, for example http://192.168.1.42.");
      return false;
    }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      setError("Enter only the ESP32 base address, such as http://192.168.1.42.");
      return false;
    }
    const normalized = url.origin;
    try {
      await poll(normalized);
      setBaseUrlState(normalized);
      setEnabled(true);
      try {
        window.localStorage.setItem("safetrix-local-wifi-url", normalized);
        setError(null);
      } catch {
        setError("Connected to the ESP32, but this browser cannot save its address for next time.");
      }
      return true;
    } catch (connectError) {
      setConnected(false);
      setError(describeLocalWifiError(connectError));
      return false;
    }
  }, [poll]);

  const disconnect = useCallback(() => {
    setEnabled(false);
    setConnected(false);
    setError(null);
  }, []);

  const sendCommand = useCallback(async (command: string) => {
    if (!baseUrl || !connected) {
      setError("Connect to the ESP32 over local Wi-Fi before sending a command.");
      return false;
    }
    try {
      const response = await fetch(`${baseUrl}/api/command`, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ command }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? `Device returned HTTP ${response.status}.`);
      return true;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Could not send the local Wi-Fi command.");
      setConnected(false);
      return false;
    }
  }, [baseUrl, connected]);

  return { baseUrl, setBaseUrl: setBaseUrlState, connected, deviceIp, reading, error, connect, disconnect, sendCommand };
}

export function useRemoteWifi() {
  const [token, setToken] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [relayConnected, setRelayConnected] = useState(false);
  const [deviceOnline, setDeviceOnline] = useState(false);
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tokenRef = useRef("");

  const poll = useCallback(async (accessToken: string, signal?: AbortSignal) => {
    const response = await fetch("/api/device/telemetry", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal,
    });
    const result = (await response.json()) as { reading?: unknown; error?: string };
    if (!response.ok) throw new Error(result.error ?? `Relay returned HTTP ${response.status}.`);
    const parsed = parseWifiReading(result.reading);
    setRelayConnected(true);
    setDeviceOnline(Boolean(parsed));
    setReading(parsed);
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        const saved = window.sessionStorage.getItem("safetrix-remote-token");
        if (saved && active) {
          tokenRef.current = saved;
          setToken(saved);
        }
      } catch {
        if (active) setError("Could not read the saved remote access key from this browser session.");
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !token) return;
    const controller = new AbortController();
    let polling = false;
    const run = async () => {
      if (polling) return;
      polling = true;
      try {
        await poll(token, controller.signal);
        setError(null);
      } catch (pollError) {
        if (controller.signal.aborted) return;
        setRelayConnected(false);
        setDeviceOnline(false);
        setReading(null);
        setError(pollError instanceof Error ? pollError.message : "The remote relay could not be reached.");
      } finally {
        polling = false;
      }
    };
    void run();
    const interval = window.setInterval(() => void run(), 1500);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [enabled, poll, token]);

  const connect = useCallback(async (accessToken: string) => {
    const normalized = accessToken.trim();
    if (!normalized) {
      setError("Enter the remote dashboard access key from your server setup.");
      return false;
    }
    setError(null);
    try {
      await poll(normalized);
      tokenRef.current = normalized;
      setToken(normalized);
      setEnabled(true);
      try {
        window.sessionStorage.setItem("safetrix-remote-token", normalized);
        setError(null);
      } catch {
        setError("Connected to the relay, but this browser cannot remember the access key for this tab.");
      }
      return true;
    } catch (connectError) {
      setRelayConnected(false);
      const message = connectError instanceof Error ? connectError.message : "Could not connect to the remote relay.";
      setError(message);
      return false;
    }
  }, [poll]);

  const disconnect = useCallback(() => {
    setEnabled(false);
    setRelayConnected(false);
    setDeviceOnline(false);
    setReading(null);
    setError(null);
    setToken("");
    tokenRef.current = "";
    try {
      window.sessionStorage.removeItem("safetrix-remote-token");
    } catch {
      setError("Disconnected from the relay, but the browser could not clear the saved access key.");
    }
  }, []);

  const sendCommand = useCallback(async (command: string) => {
    if (!tokenRef.current || !relayConnected) {
      setError("Connect to the remote Wi-Fi relay before sending a command.");
      return false;
    }
    try {
      const response = await fetch("/api/device/commands", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenRef.current}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ command }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? `Relay returned HTTP ${response.status}.`);
      return true;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Could not queue the remote command.");
      return false;
    }
  }, [relayConnected]);

  return {
    token,
    relayConnected,
    deviceOnline,
    reading,
    error,
    connect,
    disconnect,
    sendCommand,
  };
}
