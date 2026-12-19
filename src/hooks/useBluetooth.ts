"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseSensorLine } from "@/lib/hardware/parser";
import type { SensorReading } from "@/types/hardware";

const SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
const CHARACTERISTIC_UUID = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
const COMMAND_CHARACTERISTIC_UUID = "beb5483f-36e1-4688-b7f5-ea07361b26a8";
const WIFI_PROVISION_CHARACTERISTIC_UUID = "beb54840-36e1-4688-b7f5-ea07361b26a8";
const WIFI_STATUS_CHARACTERISTIC_UUID = "beb54841-36e1-4688-b7f5-ea07361b26a8";

export interface WifiProvisioningState {
  status: "idle" | "connecting" | "connected" | "failed";
  ip: string;
  message: string;
}

interface BleCharacteristic extends EventTarget {
  value?: DataView | null;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<BleCharacteristic>;
  stopNotifications(): Promise<BleCharacteristic>;
  writeValue(value: Uint8Array): Promise<void>;
}

interface BleService {
  getCharacteristic(uuid: string): Promise<BleCharacteristic>;
}

function parseWifiProvisioningStatus(line: string): WifiProvisioningState | null {
  try {
    const value = JSON.parse(line) as {
      wifi?: {
        status?: unknown;
        ip?: unknown;
        message?: unknown;
      };
    };
    const status = value.wifi?.status;
    if (status !== "idle" && status !== "connecting" && status !== "connected" && status !== "failed") return null;
    return {
      status,
      ip: typeof value.wifi?.ip === "string" ? value.wifi.ip : "",
      message: typeof value.wifi?.message === "string" ? value.wifi.message : "",
    };
  } catch {
    return null;
  }
}

interface BleServer {
  connected: boolean;
  connect(): Promise<BleServer>;
  getPrimaryService(uuid: string): Promise<BleService>;
  disconnect(): void;
}

interface BleDevice extends EventTarget {
  name?: string;
  gatt?: BleServer;
}

interface BluetoothApi {
  requestDevice(options: {
    filters: Array<{ name: string }>;
    optionalServices: string[];
  }): Promise<BleDevice>;
  getDevices?(): Promise<BleDevice[]>;
}

declare global {
  interface Navigator {
    bluetooth?: BluetoothApi;
  }
}

export function useBluetooth() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [connected, setConnected] = useState(false);
  const [deviceName, setDeviceName] = useState("");
  const [authorizedDeviceAvailable, setAuthorizedDeviceAvailable] = useState(false);
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [incoming, setIncoming] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [wifiProvisioning, setWifiProvisioning] = useState<WifiProvisioningState>({
    status: "idle",
    ip: "",
    message: "",
  });
  const deviceRef = useRef<BleDevice | null>(null);
  const commandCharacteristicRef = useRef<BleCharacteristic | null>(null);
  const wifiProvisionCharacteristicRef = useRef<BleCharacteristic | null>(null);
  const lineBufferRef = useRef("");
  const wifiStatusLineBufferRef = useRef("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const bluetooth = navigator.bluetooth;
      setSupported(Boolean(bluetooth));
      if (!bluetooth?.getDevices) return;
      void bluetooth.getDevices()
        .then((devices) => {
          if (active) setAuthorizedDeviceAvailable(devices.some((device) => device.name === "SAFETRIX-ESP32"));
        })
        .catch(() => {
          if (active) setAuthorizedDeviceAvailable(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const disconnect = useCallback(() => {
    const device = deviceRef.current;
    if (device?.gatt?.connected) device.gatt.disconnect();
    deviceRef.current = null;
    commandCharacteristicRef.current = null;
    wifiProvisionCharacteristicRef.current = null;
    setConnected(false);
    setDeviceName("");
    setReading(null);
  }, []);

  const connectDevice = useCallback(async (device: BleDevice) => {
    setError(null);
    try {
      const server = await device.gatt?.connect();
      if (!server) throw new Error("The selected device does not expose a GATT server.");
      const service = await server.getPrimaryService(SERVICE_UUID);
      const characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
      const commandCharacteristic = await service.getCharacteristic(COMMAND_CHARACTERISTIC_UUID);
      let wifiProvisionCharacteristic: BleCharacteristic | null = null;
      try {
        wifiProvisionCharacteristic = await service.getCharacteristic(WIFI_PROVISION_CHARACTERISTIC_UUID);
      } catch (characteristicError) {
        if (!(characteristicError instanceof DOMException) || characteristicError.name !== "NotFoundError") {
          throw characteristicError;
        }
      }
      let wifiStatusCharacteristic: BleCharacteristic | null = null;
      try {
        wifiStatusCharacteristic = await service.getCharacteristic(WIFI_STATUS_CHARACTERISTIC_UUID);
      } catch (characteristicError) {
        if (!(characteristicError instanceof DOMException) || characteristicError.name !== "NotFoundError") {
          throw characteristicError;
        }
      }

      const handleWifiStatusData = (value: DataView) => {
        wifiStatusLineBufferRef.current += new TextDecoder().decode(value);
        const lines = wifiStatusLineBufferRef.current.split(/\r?\n/);
        wifiStatusLineBufferRef.current = lines.pop() ?? "";
        for (const line of lines) {
          const status = parseWifiProvisioningStatus(line.trim());
          if (status) setWifiProvisioning(status);
        }
      };

      characteristic.addEventListener("characteristicvaluechanged", () => {
        const value = characteristic.value;
        if (!value) return;
        lineBufferRef.current += new TextDecoder().decode(value);
        const lines = lineBufferRef.current.split(/\r?\n/);
        lineBufferRef.current = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          setIncoming((current) => [`${new Date().toLocaleTimeString()}  ${line}`, ...current].slice(0, 20));
          const parsed = parseSensorLine(line, "bluetooth");
          if (parsed) setReading(parsed);
        }
      });
      await characteristic.startNotifications();

      if (wifiStatusCharacteristic) {
        wifiStatusCharacteristic.addEventListener("characteristicvaluechanged", () => {
          const value = wifiStatusCharacteristic?.value;
          if (!value) return;
          handleWifiStatusData(value);
        });
        await wifiStatusCharacteristic.startNotifications();
        const statusValue = await wifiStatusCharacteristic.readValue();
        const status = parseWifiProvisioningStatus(new TextDecoder().decode(statusValue).trim());
        if (status) setWifiProvisioning(status);
      } else {
        setWifiProvisioning({
          status: "idle",
          ip: "",
          message: "Wi-Fi provisioning requires the updated ESP32 firmware.",
        });
      }

      const initialReading = await characteristic.readValue();
      const initialLine = new TextDecoder().decode(initialReading).trim();
      const parsedInitialReading = parseSensorLine(initialLine, "bluetooth");
      if (parsedInitialReading) setReading(parsedInitialReading);

      device.addEventListener("gattserverdisconnected", () => {
        setConnected(false);
        setDeviceName("");
        commandCharacteristicRef.current = null;
        wifiProvisionCharacteristicRef.current = null;
        deviceRef.current = null;
        lineBufferRef.current = "";
        wifiStatusLineBufferRef.current = "";
        setWifiProvisioning((current) => current.status === "connecting"
          ? { status: "failed", ip: "", message: "Bluetooth disconnected before Wi-Fi setup finished." }
          : current);
      });
      deviceRef.current = device;
      commandCharacteristicRef.current = commandCharacteristic;
      wifiProvisionCharacteristicRef.current = wifiProvisionCharacteristic;
      setDeviceName(device.name ?? "SAFETRIX-ESP32");
      setConnected(true);
      setAuthorizedDeviceAvailable(true);
      return true;
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : "Unable to connect to the Bluetooth device.");
      disconnect();
      return false;
    }
  }, [disconnect]);

  const connect = useCallback(async () => {
    setError(null);
    const bluetooth = navigator.bluetooth;
    if (!bluetooth) {
      setError("Web Bluetooth is unavailable in this browser. Try a supported desktop Chrome or Edge browser over HTTPS.");
      return false;
    }

    try {
      const device = await bluetooth.requestDevice({
        filters: [{ name: "SAFETRIX-ESP32" }],
        optionalServices: [SERVICE_UUID],
      });
      return await connectDevice(device);
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : "Unable to find the SAFETRIX Bluetooth device.");
      return false;
    }
  }, [connectDevice]);

  const reconnectAuthorizedDevice = useCallback(async () => {
    setError(null);
    const bluetooth = navigator.bluetooth;
    if (!bluetooth?.getDevices) {
      setError("This browser cannot reconnect to previously authorized devices. Use Find SAFETRIX-ESP32 to grant browser access.");
      return false;
    }
    try {
      const device = (await bluetooth.getDevices()).find((candidate) => candidate.name === "SAFETRIX-ESP32");
      if (!device) {
        setAuthorizedDeviceAvailable(false);
        setError("No SAFETRIX-ESP32 device is authorized for this website yet. Select Find SAFETRIX-ESP32 first.");
        return false;
      }
      return await connectDevice(device);
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : "Could not reconnect to the authorized device.");
      return false;
    }
  }, [connectDevice]);

  const sendCommand = useCallback(async (command: string) => {
    const characteristic = commandCharacteristicRef.current;
    if (!characteristic) {
      setError("Connect to the ESP32 over Bluetooth before sending a command.");
      return false;
    }
    try {
      const bytes = new TextEncoder().encode(`${JSON.stringify({ command })}\n`);
      for (let offset = 0; offset < bytes.length; offset += 20) {
        await characteristic.writeValue(bytes.slice(offset, offset + 20));
      }
      setIncoming((current) => [`${new Date().toLocaleTimeString()}  TX ${JSON.stringify({ command })}`, ...current].slice(0, 20));
      return true;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send the Bluetooth command.");
      return false;
    }
  }, []);

  const provisionWifi = useCallback(async (ssid: string, password: string) => {
    const characteristic = wifiProvisionCharacteristicRef.current;
    if (!characteristic) {
      setWifiProvisioning({
        status: "failed",
        ip: "",
        message: "Connect to updated SAFETRIX firmware over Bluetooth to configure Wi-Fi.",
      });
      return false;
    }

    const encoder = new TextEncoder();
    const ssidBytes = encoder.encode(ssid);
    const passwordBytes = encoder.encode(password);
    if (
      ssidBytes.length === 0 || ssidBytes.length > 32 ||
      passwordBytes.length < 8 || passwordBytes.length > 63 ||
      /[\u0000-\u001f\u007f]/.test(ssid) || /[\u0000-\u001f\u007f]/.test(password)
    ) {
      setWifiProvisioning({
        status: "failed",
        ip: "",
        message: "Use a network name up to 32 UTF-8 bytes and a password 8–63 bytes long.",
      });
      return false;
    }

    setWifiProvisioning({ status: "connecting", ip: "", message: "Sending credentials securely over Bluetooth…" });
    try {
      const bytes = encoder.encode(`${JSON.stringify({ command: "WIFI_CONFIG", ssid, password })}\n`);
      if (bytes.length > 639) throw new Error("The Wi-Fi setup request is too large.");
      for (let offset = 0; offset < bytes.length; offset += 20) {
        await characteristic.writeValue(bytes.slice(offset, offset + 20));
      }
      return true;
    } catch (provisionError) {
      setWifiProvisioning({
        status: "failed",
        ip: "",
        message: provisionError instanceof Error ? provisionError.message : "Could not send Wi-Fi settings over Bluetooth.",
      });
      return false;
    }
  }, []);

  useEffect(() => () => disconnect(), [disconnect]);

  return {
    supported,
    connected,
    deviceName,
    authorizedDeviceAvailable,
    reading,
    incoming,
    error,
    wifiProvisioning,
    connect,
    reconnectAuthorizedDevice,
    disconnect,
    sendCommand,
    provisionWifi,
  };
}
