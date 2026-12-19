"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseSensorLine } from "@/lib/hardware/parser";
import type { SensorReading } from "@/types/hardware";

interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: "disconnect", listener: () => void): void;
  removeEventListener(type: "disconnect", listener: () => void): void;
}

interface SerialApi {
  requestPort(): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}

declare global {
  interface Navigator {
    serial?: SerialApi;
  }
}

export function useSerial() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [connected, setConnected] = useState(false);
  const [portDetails, setPortDetails] = useState("");
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [incoming, setIncoming] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const portRef = useRef<SerialPortLike | null>(null);
  const readerTaskRef = useRef<Promise<void> | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const disconnectListenerRef = useRef<(() => void) | null>(null);
  const lineBufferRef = useRef("");

  useEffect(() => {
    const timer = window.setTimeout(() => setSupported(Boolean(navigator.serial)), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const appendIncoming = useCallback((line: string) => {
    setIncoming((current) => [`${new Date().toLocaleTimeString()}  ${line}`, ...current].slice(0, 20));
  }, []);

  const startReading = useCallback(async (port: SerialPortLike) => {
    if (!port.readable) return;
    const reader = port.readable.getReader();
    readerRef.current = reader;
    const decoder = new TextDecoder();

    readerTaskRef.current = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          lineBufferRef.current += decoder.decode(value, { stream: true });
          const lines = lineBufferRef.current.split(/\r?\n/);
          lineBufferRef.current = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            appendIncoming(line);
            const parsed = parseSensorLine(line, "usb");
            if (parsed) setReading(parsed);
          }
        }
      } catch (readError) {
        setError(readError instanceof Error ? readError.message : "Serial read interrupted.");
        setConnected(false);
        setReading(null);
        portRef.current = null;
      } finally {
        if (readerRef.current === reader) readerRef.current = null;
        reader.releaseLock();
      }
    })();
  }, [appendIncoming]);

  const openPort = useCallback(async (port: SerialPortLike) => {
    await port.open({ baudRate: 115200 });
    portRef.current = port;
    const info = port.getInfo?.();
    setPortDetails(info?.usbVendorId
      ? `USB ${info.usbVendorId.toString(16).padStart(4, "0")}:${info.usbProductId?.toString(16).padStart(4, "0") ?? "----"}`
      : "Selected USB port");
    const onDisconnect = () => {
      setConnected(false);
      setReading(null);
      setPortDetails("");
      portRef.current = null;
      disconnectListenerRef.current = null;
    };
    disconnectListenerRef.current = onDisconnect;
    port.addEventListener("disconnect", onDisconnect);
    setConnected(true);
    void startReading(port);
  }, [startReading]);

  const connect = useCallback(async () => {
    setError(null);
    setReading(null);
    if (!navigator.serial) {
      const isAndroid = /Android/i.test(navigator.userAgent);
      setError(isAndroid
        ? "Android Chrome does not support Web Serial. Use USB Serial on desktop Chrome/Edge, or connect over BLE/Wi-Fi."
        : "Web Serial is not supported here. Use desktop Chrome or Edge on a secure HTTPS or localhost page.");
      return false;
    }

    try {
      const port = await navigator.serial.requestPort();
      await openPort(port);
      return true;
    } catch (connectError) {
      const message = connectError instanceof Error ? connectError.message : "Unable to open the serial port.";
      setError(message);
      setConnected(false);
      return false;
    }
  }, [openPort]);

  const reconnect = useCallback(async () => {
    setError(null);
    if (!navigator.serial) {
      setError(/Android/i.test(navigator.userAgent)
        ? "Android Chrome does not support Web Serial. Use BLE or Wi-Fi on this device."
        : "Web Serial is not supported in this browser.");
      return false;
    }
    try {
      const [port] = await navigator.serial.getPorts();
      if (!port) {
        setError("No previously authorized USB port found. Select USB Port to authorize the ESP32.");
        return false;
      }
      await openPort(port);
      return true;
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : "Could not reconnect to the authorized USB port.");
      return false;
    }
  }, [openPort]);

  const disconnect = useCallback(async () => {
    setError(null);
    const port = portRef.current;
    if (!port) {
      setConnected(false);
      setReading(null);
      return;
    }
    try {
      await readerRef.current?.cancel();
      await readerTaskRef.current;
      const onDisconnect = disconnectListenerRef.current;
      if (onDisconnect) port.removeEventListener("disconnect", onDisconnect);
      disconnectListenerRef.current = null;
      await port.close();
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : "Unable to disconnect.");
    } finally {
      portRef.current = null;
      setConnected(false);
      setReading(null);
      setPortDetails("");
    }
  }, []);

  const sendCommand = useCallback(async (command: string) => {
    const port = portRef.current;
    if (!port?.writable) {
      setError("Connect the ESP32 before sending a command.");
      return false;
    }
    try {
      const writer = port.writable.getWriter();
      try {
        await writer.write(new TextEncoder().encode(`${JSON.stringify({ command })}\n`));
      } finally {
        writer.releaseLock();
      }
      appendIncoming(`TX  ${JSON.stringify({ command })}`);
      return true;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send command.");
      return false;
    }
  }, [appendIncoming]);

  useEffect(() => () => {
    void readerRef.current?.cancel().catch(() => undefined);
    const port = portRef.current;
    const onDisconnect = disconnectListenerRef.current;
    if (port && onDisconnect) port.removeEventListener("disconnect", onDisconnect);
    if (port) void port.close().catch(() => undefined);
  }, []);

  return { supported, connected, portDetails, reading, incoming, error, connect, reconnect, disconnect, sendCommand };
}
