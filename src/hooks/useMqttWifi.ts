"use client";

import { connect as connectMqtt, type MqttClient } from "mqtt";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseSensorLine } from "@/lib/hardware/parser";
import type { SensorReading } from "@/types/hardware";

export interface MqttSettings {
  url: string;
  username: string;
  password: string;
  topic: string;
}

const EMPTY_SETTINGS: MqttSettings = {
  url: "",
  username: "",
  password: "",
  topic: "safetrix/device",
};

function isValidSettings(settings: MqttSettings) {
  try {
    const url = new URL(settings.url.trim());
    return url.protocol === "wss:"
      && !url.username
      && !url.password
      && settings.topic.trim().length > 0
      && settings.topic.trim().length <= 128
      && !/[+#]/.test(settings.topic);
  } catch {
    return false;
  }
}

export function useMqttWifi() {
  const [settings, setSettings] = useState<MqttSettings>(EMPTY_SETTINGS);
  const [connected, setConnected] = useState(false);
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clientRef = useRef<MqttClient | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        const saved = window.sessionStorage.getItem("safetrix-mqtt-settings");
        if (saved && active) {
          const parsed = JSON.parse(saved) as Partial<MqttSettings>;
          setSettings({
            url: typeof parsed.url === "string" ? parsed.url : "",
            username: typeof parsed.username === "string" ? parsed.username : "",
            password: typeof parsed.password === "string" ? parsed.password : "",
            topic: typeof parsed.topic === "string" ? parsed.topic : EMPTY_SETTINGS.topic,
          });
        }
      } catch {
        if (active) setError("Could not read the saved MQTT settings from this browser session.");
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const updateSettings = useCallback((updates: Partial<MqttSettings>) => {
    setSettings((current) => ({ ...current, ...updates }));
  }, []);

  const connect = useCallback(async (nextSettings: MqttSettings) => {
    if (!isValidSettings(nextSettings)) {
      setError("Use a secure wss:// broker URL and a topic without MQTT wildcards.");
      return false;
    }

    clientRef.current?.end(true);
    clientRef.current = null;
    setConnected(false);
    setReading(null);
    setError(null);
    const topic = nextSettings.topic.trim();
    const clientId = `safetrix-web-${crypto.randomUUID()}`;
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        setError("Timed out connecting to the secure MQTT broker.");
        client.end(true);
        resolve(false);
      }, 12000);
      const client = connectMqtt(nextSettings.url.trim(), {
        username: nextSettings.username || undefined,
        password: nextSettings.password || undefined,
        clientId,
        clean: true,
        connectTimeout: 10000,
        reconnectPeriod: 3000,
        rejectUnauthorized: true,
      });
      clientRef.current = client;
      client.on("connect", () => {
        client.subscribe(topic, { qos: 0 }, (subscribeError) => {
          if (subscribeError) {
            setError(`Could not subscribe to the MQTT telemetry topic: ${subscribeError.message}`);
            client.end(true);
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
              resolve(false);
            }
            return;
          }
          setConnected(true);
          setError(null);
          setSettings(nextSettings);
          try {
            window.sessionStorage.setItem("safetrix-mqtt-settings", JSON.stringify(nextSettings));
          } catch {
            setError("Connected, but the browser could not save MQTT settings for this tab.");
          }
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            resolve(true);
          }
        });
      });
      client.on("message", (receivedTopic, payload) => {
        if (receivedTopic !== topic) return;
        const parsed = parseSensorLine(payload.toString(), "wifi");
        if (!parsed) {
          setError("The MQTT topic sent a message that was not a valid SAFETRIX sensor reading.");
          return;
        }
        setReading(parsed);
      });
      client.on("error", (connectionError) => {
        setError(`MQTT connection error: ${connectionError.message}`);
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          resolve(false);
        }
      });
      client.on("close", () => {
        if (clientRef.current !== client) return;
        setConnected(false);
        setReading(null);
      });
    });
  }, []);

  const disconnect = useCallback(() => {
    const client = clientRef.current;
    clientRef.current = null;
    client?.end(true);
    setConnected(false);
    setReading(null);
    setError(null);
    try {
      window.sessionStorage.removeItem("safetrix-mqtt-settings");
    } catch {
      setError("Disconnected, but the browser could not clear saved MQTT settings.");
    }
  }, []);

  const sendCommand = useCallback(async (command: string) => {
    const client = clientRef.current;
    if (!client?.connected) {
      setError("Connect to the secure MQTT broker before sending a command.");
      return false;
    }
    return new Promise<boolean>((resolve) => {
      client.publish(`${settings.topic.trim()}/commands`, JSON.stringify({ command }), { qos: 0 }, (publishError) => {
        if (publishError) {
          setError(`Could not publish the MQTT command: ${publishError.message}`);
          resolve(false);
          return;
        }
        resolve(true);
      });
    });
  }, [settings.topic]);

  useEffect(() => () => {
    clientRef.current?.end(true);
    clientRef.current = null;
  }, []);

  return { settings, updateSettings, connected, reading, error, connect, disconnect, sendCommand };
}
