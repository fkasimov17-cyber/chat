/**
 * Native WebSocket client with automatic exponential-backoff reconnection,
 * heartbeat ping/pong, and event subscription.
 */

export class WsClient {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.listeners = new Map();
    this.queue = [];
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.status = 'connecting'; // 'connecting' | 'connected'
    this.manuallyClosed = false;
  }

  /**
   * Subscribe to a server event or internal lifecycle event ('status').
   */
  on(eventType, handler) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType).add(handler);
    return () => this.listeners.get(eventType)?.delete(handler);
  }

  emit(eventType, payload) {
    const handlers = this.listeners.get(eventType);
    if (!handlers) return;
    for (const fn of handlers) {
      fn(payload);
    }
  }

  setStatus(nextStatus) {
    this.status = nextStatus;
    this.emit('status', nextStatus);
  }

  connect() {
    this.manuallyClosed = false;
    clearTimeout(this.reconnectTimer);
    this.setStatus('connecting');

    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.reconnectAttempts = 0;
      this.setStatus('connected');
      this.startHeartbeat();
      this.flushQueue();
      this.emit('open', {});
    });

    this.ws.addEventListener('message', (event) => {
      let packet;
      try {
        packet = JSON.parse(event.data);
      } catch {
        return;
      }
      if (packet?.type) {
        this.emit(packet.type, packet.payload || {});
      }
    });

    this.ws.addEventListener('close', () => {
      this.stopHeartbeat();
      this.setStatus('connecting');
      this.emit('close', {});
      if (!this.manuallyClosed) {
        this.scheduleReconnect();
      }
    });

    this.ws.addEventListener('error', () => {
      // 'close' event triggers reconnection
    });
  }

  send(type, payload = {}) {
    const data = JSON.stringify({ type, payload });
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(data);
    } else {
      // Queue non-ephemeral packets until reconnection succeeds
      if (type !== 'ping' && !type.startsWith('typing:')) {
        this.queue.push(data);
      }
    }
  }

  flushQueue() {
    while (this.queue.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(this.queue.shift());
    }
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.send('ping');
      }
    }, 25000);
  }

  stopHeartbeat() {
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    const delay = Math.min(15000, 1000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }
}
