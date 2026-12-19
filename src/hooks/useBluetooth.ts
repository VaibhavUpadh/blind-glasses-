"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseSensorLine } from "@/lib/hardware/parser";
import type { SensorReading } from "@/types/hardware";

const SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
const CHARACTERISTIC_UUID = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
const COMMAND_CHARACTERISTIC_UUID = "beb5483f-36e1-4688-b7f5-ea07361b26a8";

interface BleCharacteristic extends EventTarget {
  value?: DataView | null;
  startNotifications(): Promise<BleCharacteristic>;
  stopNotifications(): Promise<BleCharacteristic>;
  writeValue(value: Uint8Array): Promise<void>;
}

interface BleService {
  getCharacteristic(uuid: string): Promise<BleCharacteristic>;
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
  const deviceRef = useRef<BleDevice | null>(null);
  const commandCharacteristicRef = useRef<BleCharacteristic | null>(null);
  const lineBufferRef = useRef("");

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
      await characteristic.startNotifications();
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
      device.addEventListener("gattserverdisconnected", () => {
        setConnected(false);
        setDeviceName("");
        commandCharacteristicRef.current = null;
        deviceRef.current = null;
      });
      deviceRef.current = device;
      commandCharacteristicRef.current = commandCharacteristic;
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

  useEffect(() => () => disconnect(), [disconnect]);

  return {
    supported,
    connected,
    deviceName,
    authorizedDeviceAvailable,
    reading,
    incoming,
    error,
    connect,
    reconnectAuthorizedDevice,
    disconnect,
    sendCommand,
  };
}
