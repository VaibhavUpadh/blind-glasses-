"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseSensorLine } from "@/lib/hardware/parser";
import type { SensorReading } from "@/types/hardware";

interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: "disconnect", listener: () => void): void;
  removeEventListener(type: "disconnect", listener: () => void): void;
}

declare global {
  interface Navigator {
    serial?: {
      requestPort(): Promise<SerialPortLike>;
    };
  }
}

export function useSerial() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [connected, setConnected] = useState(false);
  const [reading, setReading] = useState<SensorReading | null>(null);
  const [incoming, setIncoming] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const portRef = useRef<SerialPortLike | null>(null);
  const readerTaskRef = useRef<Promise<void> | null>(null);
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
            const parsed = parseSensorLine(line);
            if (parsed) setReading(parsed);
          }
        }
      } catch (readError) {
        setError(readError instanceof Error ? readError.message : "Serial read interrupted.");
        setConnected(false);
      } finally {
        reader.releaseLock();
      }
    })();
  }, [appendIncoming]);

  const connect = useCallback(async () => {
    setError(null);
    if (!navigator.serial) {
      setError("Web Serial is not supported here. Use Chrome or Edge on a secure HTTPS or localhost page.");
      return false;
    }

    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      portRef.current = port;
      setConnected(true);
      await startReading(port);
      port.addEventListener("disconnect", () => {
        setConnected(false);
        portRef.current = null;
      });
      return true;
    } catch (connectError) {
      const message = connectError instanceof Error ? connectError.message : "Unable to open the serial port.";
      setError(message);
      setConnected(false);
      return false;
    }
  }, [startReading]);

  const disconnect = useCallback(async () => {
    setError(null);
    const port = portRef.current;
    if (!port) {
      setConnected(false);
      return;
    }
    try {
      await port.close();
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : "Unable to disconnect.");
    } finally {
      portRef.current = null;
      setConnected(false);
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
      await writer.write(new TextEncoder().encode(`${JSON.stringify({ command })}\n`));
      writer.releaseLock();
      appendIncoming(`TX  ${JSON.stringify({ command })}`);
      return true;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send command.");
      return false;
    }
  }, [appendIncoming]);

  useEffect(() => () => {
    void readerTaskRef.current?.catch(() => undefined);
  }, []);

  return { supported, connected, reading, incoming, error, connect, disconnect, sendCommand };
}
