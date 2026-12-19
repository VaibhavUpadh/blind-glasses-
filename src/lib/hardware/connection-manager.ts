import type { SensorReading } from "@/types/hardware";

export type TransportId = "usb" | "wifi" | "bluetooth";

export interface TransportAdapter {
  connect(): Promise<boolean>;
  disconnect(): void | Promise<void>;
  sendCommand(command: string): Promise<boolean>;
}

export class ConnectionManager {
  private readonly transports = new Map<TransportId, TransportAdapter>();
  private readonly connectionListeners = new Set<(transport: TransportId | null) => void>();
  private readonly readingListeners = new Set<(reading: SensorReading | null) => void>();
  private activeTransport: TransportId | null = null;
  private connectionAttempt = 0;
  private disconnection = Promise.resolve();

  register(transport: TransportId, adapter: TransportAdapter) {
    this.transports.set(transport, adapter);
  }

  getActiveTransport() {
    return this.activeTransport;
  }

  onConnectionChange(listener: (transport: TransportId | null) => void) {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  onDistanceUpdate(listener: (reading: SensorReading | null) => void) {
    this.readingListeners.add(listener);
    return () => this.readingListeners.delete(listener);
  }

  async connect(transport: TransportId, connectWith?: () => Promise<boolean>) {
    const attempt = ++this.connectionAttempt;
    await this.disconnectActive();
    if (attempt !== this.connectionAttempt) return false;
    const adapter = this.transports.get(transport);
    if (!adapter || !(await (connectWith ?? adapter.connect)())) return false;
    if (attempt !== this.connectionAttempt) {
      await adapter.disconnect();
      return false;
    }
    this.activeTransport = transport;
    this.emitConnection();
    return true;
  }

  async disconnect(transport?: TransportId) {
    if (transport && this.activeTransport !== transport) return;
    this.connectionAttempt += 1;
    await this.disconnectActive();
  }

  private async disconnectActive() {
    const current = this.activeTransport;
    this.activeTransport = null;
    this.emitConnection();
    this.emitReading(null);
    const pending = this.disconnection.then(async () => {
      if (current) await this.transports.get(current)?.disconnect();
    });
    this.disconnection = pending;
    try {
      await pending;
    } catch (error) {
      if (this.disconnection === pending) this.disconnection = Promise.resolve();
      throw error;
    }
  }

  async sendCommand(command: string) {
    if (!this.activeTransport) return false;
    return this.transports.get(this.activeTransport)?.sendCommand(command) ?? false;
  }

  publishReading(reading: SensorReading | null) {
    this.emitReading(this.activeTransport ? reading : null);
  }

  reportConnection(transport: TransportId, connected: boolean) {
    if (connected && !this.activeTransport) {
      this.connectionAttempt += 1;
      this.activeTransport = transport;
      this.emitConnection();
    }
    if (!connected && this.activeTransport === transport) {
      this.connectionAttempt += 1;
      this.activeTransport = null;
      this.emitConnection();
      this.emitReading(null);
    }
  }

  private emitConnection() {
    for (const listener of this.connectionListeners) listener(this.activeTransport);
  }

  private emitReading(reading: SensorReading | null) {
    for (const listener of this.readingListeners) listener(reading);
  }
}
