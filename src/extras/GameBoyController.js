export default class GameBoyController {
  constructor(options = {}) {
    this.host = options.host || 'localhost';
    this.port = options.port || 9998;
    this.autoReconnect = options.autoReconnect !== false;
    this.reconnectDelay = options.reconnectDelay || 1000;
    this.maxReconnectAttempts = options.maxReconnectAttempts || 10;

    this.websocket = null;
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;

    this.onButtonPress = null;
    this.onButtonRelease = null;
    this.onConnect = null;
    this.onDisconnect = null;
    this.onError = null;

    this.currentState = {
      GB_A: false,
      GB_B: false,
      GB_RIGHT: false,
      GB_LEFT: false,
      GB_UP: false,
      GB_DOWN: false,
      GB_SELECT: false,
      GB_START: false,
    };
    this.previousState = { ...this.currentState };
  }

  connect() {
    if (this.websocket && this.websocket.readyState === WebSocket.OPEN) return;
    const url = `ws://${this.host}:${this.port}`;
    try {
      this.websocket = new WebSocket(url);
      this.setupEventListeners();
    } catch (error) {
      if (this.onError) this.onError(error);
      this.handleReconnect();
    }
  }

  disconnect() {
    this.autoReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.websocket) {
      this.websocket.close();
      this.websocket = null;
    }
    for (const key of Object.keys(this.currentState)) {
      this.currentState[key] = false;
    }
    this.isConnected = false;
    this.reconnectAttempts = 0;
  }

  setupEventListeners() {
    if (!this.websocket) return;
    this.websocket.onopen = (ev) => {
      this.isConnected = true;
      this.reconnectAttempts = 0;
      if (this.onConnect) this.onConnect(ev);
    };
    this.websocket.onmessage = (ev) => {
      try {
        this.handleButtonData(JSON.parse(ev.data));
      } catch (error) {
        if (this.onError) this.onError(error);
      }
    };
    this.websocket.onclose = (ev) => {
      this.isConnected = false;
      if (this.onDisconnect) this.onDisconnect(ev);
      this.handleReconnect();
    };
    this.websocket.onerror = (ev) => {
      if (this.onError) this.onError(ev);
    };
  }

  handleButtonData(nextState) {
    this.previousState = { ...this.currentState };
    this.currentState = { ...nextState };
    const pressed = [];
    const released = [];

    for (const key of Object.keys(this.currentState)) {
      const prev = this.previousState[key];
      const cur = this.currentState[key];
      if (!prev && cur) pressed.push(key);
      else if (prev && !cur) released.push(key);
    }

    if (pressed.length > 0 && this.onButtonPress) {
      this.onButtonPress(this.currentState, pressed);
    }
    if (released.length > 0 && this.onButtonRelease) {
      this.onButtonRelease(this.currentState, released);
    }
  }

  handleReconnect() {
    if (!this.autoReconnect || this.reconnectAttempts >= this.maxReconnectAttempts) return;
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => this.connect(), this.reconnectDelay);
  }

  setOnButtonPress(cb) {
    this.onButtonPress = cb;
  }

  setOnButtonRelease(cb) {
    this.onButtonRelease = cb;
  }

  destroy() {
    this.disconnect();
  }
}
