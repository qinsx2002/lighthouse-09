import PartySocket from 'partysocket';
import { v4 as uuidv4 } from 'uuid';
import { Color } from 'three/webgpu';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { HOME_POSITION, PROXIMITY_DISTANCE } from '../config/constants.js';
import {
  IS_SAMSY_MODE,
  perfStats,
  queryParams,
  runtimeFlags,
  setConnectedCount,
  setUserActive,
} from '../config/env.js';
import { mainScene } from '../engine/MainScene.js';
import { avatarManager } from '../avatar/AvatarManager.js';
import { avatarFactory } from '../avatar/AvatarFactory.js';
import { EmojiParticles } from '../world/ParticleSystem.js';

const tempColor = new Color();
// 移除硬编码原作者 PartyKit 地址：未配置 VITE_PARTY_HOST 或 ?partyHost= 时优雅保持本地单机模式
const PARTY_HOST =
  (typeof queryParams?.partyHost === 'string' && queryParams.partyHost.trim()) ||
  (import.meta.env?.VITE_PARTY_HOST || '').trim() ||
  '';
const MAX_REMOTE_PARTICLE_EMITTERS = 7;
const IDLE_TIMEOUT_SECONDS = 300;
const POSITION_SYNC_INTERVAL_MS = 50; // 20Hz throttle for continuous movement
let activeRemoteParticles = 0;

class MultiplayerManager {
  constructor(room = 'portfolio-world', playerId = null) {
    this.attemptConnect = false;
    this.wasClose = false;
    this.lastPosition = {
      x: HOME_POSITION.x,
      y: HOME_POSITION.y,
      z: HOME_POSITION.z,
    };
    this.lastAnimation = 'IDLE';
    this.lastDirection = 0;
    this.dancers = [];
    this.lastMessage = null;
    this.lastMoveSentAt = 0;
    this.creationList = {};

    this.socket = null;
    this.host = PARTY_HOST;
    this.room = room;
    this.isConnected = false;
    this.playerId = playerId || uuidv4();
    this.closestPlayerId = null;
    this.playerAvatars = new Map();
    this.interpolationSpeed = 10;
    this.rotationSpeed = 10;
    this.positionThreshold = 0.01;
    this.rotationThreshold = 0.01;
    this.localPlayer = null;

    this.character = {
      id: this.playerId,
      x: 0,
      y: 0,
      z: 0,
      animation: 'IDLE',
      direction: 0,
      timestamp: Date.now(),
      color: 0x242424,
    };

    if (IS_SAMSY_MODE && typeof window !== 'undefined') {
      window.multiplayer = this;
    }
  }

  bindPlayer(playerInstance) {
    this.localPlayer = playerInstance;
  }

  init() {
    if (this.isConnected !== true) {
      this.connect();
      this.setupPageCloseHandlers();
    }
  }

  update(dt) {
    this.updateAvatarInterpolations(dt);
  }

  updateAvatarInterpolations(dt) {
    this.playerAvatars.forEach((avatar) => {
      if (!avatar.targetPosition || avatar.targetRotation == null) return;

      const curPos = avatar.position;
      const targetPos = avatar.targetPosition;
      const curRot = avatar.rotationY || 0;
      const targetRot = avatar.targetRotation;

      const dist = Math.sqrt(
        (targetPos.x - curPos.x) ** 2 +
          (targetPos.y - curPos.y) ** 2 +
          (targetPos.z - curPos.z) ** 2
      );

      if (dist > this.positionThreshold) {
        const tXZ = Math.min(1, this.interpolationSpeed * dt);
        const tY = Math.min(1, this.interpolationSpeed * dt * 3);
        curPos.x = this.lerp(curPos.x, targetPos.x, tXZ);
        curPos.y = this.lerp(curPos.y, targetPos.y, tY);
        curPos.z = this.lerp(curPos.z, targetPos.z, tXZ);
      } else {
        curPos.x = targetPos.x;
        curPos.y = targetPos.y;
        curPos.z = targetPos.z;
      }

      const rotDiff = this.getShortestRotationDiff(curRot, targetRot);
      if (Math.abs(rotDiff) > this.rotationThreshold) {
        const tRot = Math.min(1, this.rotationSpeed * dt);
        avatar.rotationY = curRot + rotDiff * tRot;
      } else {
        avatar.rotationY = targetRot;
      }
    });
  }

  lerp(a, b, t) {
    return a + (b - a) * t;
  }

  getShortestRotationDiff(from, to) {
    let diff = to - from;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    return diff;
  }

  connect() {
    if (this.attemptConnect === true) return;
    if (!this.host) {
      // 未配置多人主机时静默停留在单机模式，不发起无效外网 WebSocket 请求
      this.isConnected = false;
      return;
    }
    this.attemptConnect = true;

    try {
      const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(this.host);
      this.socket = new PartySocket({
        host: this.host,
        room: this.room,
        protocol: isLocalHost ? 'ws' : 'wss',
        maxRetries: 0,
      });

      this.socket.addEventListener('open', () => {
        this.isConnected = true;
        this.sendMessage({
          type: 'join',
          data: {
            id: this.playerId,
            x: this.character.x,
            y: this.character.y,
            z: this.character.z,
            animation: this.character.animation,
            direction: this.character.direction,
            color: this.character.color || 0x242424,
            emissiveAndFaceIndex: this.character.emissiveAndFaceIndex || [1.5, 0, 0, 0],
            isSamsy: IS_SAMSY_MODE,
          },
        });
        this.addEvents();
      });

      this.socket.addEventListener('message', (event) => {
        try {
          this.handleMessage(JSON.parse(event.data));
        } catch (err) {
          console.warn('[MultiplayerManager] Failed to parse server message:', err);
        }
      });

      this.socket.addEventListener('close', () => {
        this.isConnected = false;
      });

      this.socket.addEventListener('error', () => {
        this.disconnect();
        this.isConnected = false;
      });
    } catch {
      this.isConnected = false;
    }
  }

  setupPageCloseHandlers() {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeunload', () => this.cleanupAndDisconnect());
    window.addEventListener('unload', () => this.cleanupAndDisconnect());
    window.addEventListener('pagehide', () => this.cleanupAndDisconnect());
  }

  cleanupAndDisconnect() {
    if (this.isConnected && this.socket) {
      try {
        this.sendMessage({ type: 'leave', data: { id: this.playerId } });
      } catch (err) {
        console.debug('[MultiplayerManager] Failed to send leave message during cleanup:', err);
      }
    }
    this.playerAvatars.forEach((_val, id) => {
      this.removePlayerAvatar(id);
    });
    this.playerAvatars.clear();
    this.creationList = {};
    this.disconnect();
    this.removeEvents();
  }

  disconnect() {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
      this.isConnected = false;
      setConnectedCount('TIMED OUT');
    }
  }

  handleMessage(msg) {
    switch (msg.type) {
      case 'initial-state':
        if (Array.isArray(msg.characters)) {
          msg.characters.forEach((ch) => this.updateMultiPlayer(ch));
        }
        break;
      case 'character-joined':
      case 'character-updated':
        this.updateMultiPlayer(msg.character);
        break;
      case 'batch-updated':
        if (Array.isArray(msg.characters)) {
          for (let i = 0; i < msg.characters.length; i++) {
            this.updateMultiPlayer(msg.characters[i]);
          }
        }
        break;
      case 'character-left':
        this.removePlayerAvatar(msg.characterId);
        break;
    }
  }

  updatePosition(x, y, z, direction = null, animation = 'IDLE') {
    this.checkProximity(false);
    if (this.isConnected === false) return;

    const animChanged = this.character.animation !== animation;
    const moved = Math.sqrt(
      (this.lastPosition.x - x) ** 2 +
        (this.lastPosition.y - y) ** 2 +
        (this.lastPosition.z - z) ** 2
    );
    const turned = Math.abs(this.lastDirection - (direction ?? 0));
    if (!(moved > 0.1 || animChanged || turned > 0.1)) return;

    const now = Date.now();
    if (!animChanged && now - this.lastMoveSentAt < POSITION_SYNC_INTERVAL_MS) return;
    this.lastMoveSentAt = now;

    this.lastDirection = direction;
    this.lastPosition.x = x;
    this.lastPosition.y = y;
    this.lastPosition.z = z;
    this.lastAnimation = animation;

    this.character.x = Math.round(x * 100) / 100;
    this.character.y = Math.round(y * 100) / 100;
    this.character.z = Math.round(z * 100) / 100;
    this.character.animation = animation;
    if (direction !== null) this.character.direction = Math.round(direction * 1000) / 1000;
    this.character.timestamp = now;

    this.sendMessage({
      type: 'move',
      data: {
        id: this.playerId,
        x: this.character.x,
        y: this.character.y,
        z: this.character.z,
        direction: this.character.direction,
        animation: this.character.animation,
        color: this.character.color,
        emissiveAndFaceIndex: this.character.emissiveAndFaceIndex,
      },
    });
  }

  setDancers(dancers) {
    this.dancers = dancers;
  }

  checkProximity(reset = false) {
    if (!this.localPlayer?.avatar) return;
    if (reset === true) {
      this.wasClose = false;
    }

    const playerPos = this.localPlayer.avatar.position;
    let closest = false;

    for (const [, remote] of this.playerAvatars) {
      if (
        Math.abs(playerPos.x - remote.position.x) < PROXIMITY_DISTANCE &&
        Math.abs(playerPos.z - remote.position.z) < PROXIMITY_DISTANCE &&
        Math.abs(playerPos.y - remote.position.y) < PROXIMITY_DISTANCE
      ) {
        closest = remote;
      }
    }

    for (let i = 0; i < this.dancers.length; i++) {
      const dancer = this.dancers[i];
      if (
        Math.abs(playerPos.x - dancer.position.x) < PROXIMITY_DISTANCE &&
        Math.abs(playerPos.z - dancer.position.z) < PROXIMITY_DISTANCE &&
        Math.abs(playerPos.y - dancer.position.y) < PROXIMITY_DISTANCE
      ) {
        closest = dancer;
        break;
      }
    }

    if (closest === false && this.wasClose === true) {
      this.wasClose = false;
      eventBus.emit(Events.PROXIMITY, false);
    } else if (closest !== false && this.wasClose === false) {
      this.wasClose = true;
      this.closestPlayerId = null;
      eventBus.emit(Events.PROXIMITY, closest);
    }
  }

  updateDirection(direction) {
    this.character.direction = direction;
    this.character.timestamp = Date.now();
    this.sendMessage({
      type: 'move',
      data: { id: this.playerId, direction: this.character.direction },
    });
  }

  updateColor(colorHex, emissiveAndFaceIndex) {
    this.character.color = colorHex;
    this.character.emissiveAndFaceIndex = emissiveAndFaceIndex;
    this.character.timestamp = Date.now();
    this.sendMessage({
      type: 'color',
      data: {
        id: this.playerId,
        color: this.character.color,
        emissiveAndFaceIndex: this.character.emissiveAndFaceIndex,
      },
    });
  }

  async updateMultiPlayer(data) {
    if (!data) return;

    if (data.id !== this.playerId && this.playerAvatars.has(data.id)) {
      const avatar = this.playerAvatars.get(data.id);
      if (data.timestamp < avatar.timestamp) return;

      if (avatar.targetPosition) {
        avatar.targetPosition.x = data.x;
        avatar.targetPosition.y = data.y;
        avatar.targetPosition.z = data.z;
      } else {
        avatar.targetPosition = { x: data.x, y: data.y, z: data.z };
      }
      avatar.targetRotation = data.direction;
      if (data.animation && data.animation !== avatar.currentAnimation) {
        avatar.animate(data.animation);
        avatar.currentAnimation = data.animation;
      }
      avatar.timestamp = data.timestamp;
      tempColor.set(data.color);
      if (Array.isArray(avatar.color)) {
        avatar.color[0] = tempColor.r;
        avatar.color[1] = tempColor.g;
        avatar.color[2] = tempColor.b;
      } else {
        avatar.color = [tempColor.r, tempColor.g, tempColor.b];
      }
      avatar.emissiveAndFaceIndex = data.emissiveAndFaceIndex || [1.5, 0, 0, 0];
      this.checkProximity(false);
    } else if (data.id !== this.playerId && this.creationList[data.id] === undefined) {
      try {
        if (Math.abs(data.x - HOME_POSITION.x) < 5 && Math.abs(data.z - HOME_POSITION.z) < 5) {
          return;
        }
        this.creationList[data.id] = true;
        const avatar = await avatarFactory.get();
        if (typeof perfStats.CONNECTED === 'number') {
          setConnectedCount(perfStats.CONNECTED + 1);
        }

        avatar.timestamp = 0;
        avatar.emissiveAndFaceIndex = data.emissiveAndFaceIndex || [1.5, 0, 0, 0];
        avatar.scale = data.isSamsy === true ? { x: 2, y: 2, z: 2 } : { x: 1.65, y: 1.65, z: 1.65 };

        const spawnPos = { x: data.x, y: data.y, z: data.z };
        avatar.position = { ...spawnPos };
        avatar.targetPosition = { ...spawnPos };

        const dir = data.direction !== undefined ? data.direction : 0;
        avatar.rotationY = dir;
        avatar.targetRotation = dir;

        if (data.animation) {
          avatar.animate(data.animation);
          avatar.lastServerAnimation = data.animation;
        }
        tempColor.set(data.color);
        avatar.color = [tempColor.r, tempColor.g, tempColor.b];
        this.playerAvatars.set(data.id, avatar);

        if (activeRemoteParticles < MAX_REMOTE_PARTICLE_EMITTERS) {
          avatar.lastPosition = {
            x: avatar.position.x,
            y: avatar.position.y,
            z: avatar.position.z,
          };
          avatar.particles = new EmojiParticles(avatar, () => {
            const moved =
              Math.abs(avatar.lastPosition.z - avatar.position.z) > 0.01 ||
              Math.abs(avatar.lastPosition.x - avatar.position.x) > 0.01;
            avatar.lastPosition.x = avatar.position.x;
            avatar.lastPosition.y = avatar.position.y;
            avatar.lastPosition.z = avatar.position.z;
            return moved;
          });
          avatar.particles.active = true;
          mainScene.add(avatar.particles);
          activeRemoteParticles++;
        }
      } catch (err) {
        delete this.creationList[data.id];
        console.warn('[MultiplayerManager] Failed to spawn remote avatar:', data.id, err);
      }
    }
  }

  removePlayerAvatar(id) {
    delete this.creationList[id];
    if (this.playerAvatars.has(id)) {
      const avatar = this.playerAvatars.get(id);
      avatarManager.remove(avatar);
      if (typeof perfStats.CONNECTED === 'number') {
        setConnectedCount(Math.max(1, perfStats.CONNECTED - 1));
      }
      if (avatar.particles != null) {
        mainScene.remove(avatar.particles);
        avatar.particles.dispose();
        avatar.particles = null;
        activeRemoteParticles--;
      }
      this.playerAvatars.delete(id);
      if (this.closestPlayerId === id) {
        this.closestPlayerId = null;
        eventBus.emit(Events.PROXIMITY, false);
      }
    }
    if (id === this.playerId) {
      this.cleanupAndDisconnect();
    }
  }

  sendMessage(payload) {
    if (!this.isConnected || !this.socket) return;
    this.socket.send(JSON.stringify(payload));
  }

  getCharacterState() {
    return { ...this.character };
  }

  isClientConnected() {
    return this.isConnected;
  }

  getPlayerId() {
    return this.playerId;
  }

  isMyMessage(id) {
    return id === this.playerId;
  }

  addEvents() {
    if (this.updateEvent == null) {
      this.updateEvent = this.update.bind(this);
      eventBus.on(Events.PRE_UPDATE, this.updateEvent);
    }
    this.checkUpActive();
  }

  checkUpActive() {
    if (this.isConnected === false) return;
    if (this.tween != null) {
      this.tween.kill();
      this.tween = null;
    }
    this.tween = gsap.delayedCall(IDLE_TIMEOUT_SECONDS, () => {
      if (runtimeFlags.userActive === true) {
        setUserActive(false);
        this.checkUpActive();
      } else {
        this.cleanupAndDisconnect();
      }
    });
  }

  removeEvents() {
    if (this.updateEvent != null) {
      eventBus.off(Events.PRE_UPDATE, this.updateEvent);
      this.updateEvent = null;
    }
  }

  teleportToPlayer(index, offsetX = 0) {
    if (!this.playerAvatars || !this.localPlayer) return false;
    const list = Array.from(this.playerAvatars.values());
    if (index < 0 || index >= list.length) return false;
    const target = list[index];
    if (!target || !target.position) return false;
    const dest = { x: target.position.x + offsetX, y: target.position.y, z: target.position.z };
    this.localPlayer.avatar.position = dest;
    this.localPlayer.capsule.position.set(dest.x, dest.y, dest.z);
    this.updatePosition(dest.x, dest.y, dest.z, this.localPlayer.avatar.rotationY || 0, 'IDLE');
    return true;
  }

  getConnectedPlayersInfo() {
    if (!this.playerAvatars) return [];
    const list = [];
    let index = 0;
    for (const [id, avatar] of this.playerAvatars) {
      list.push({
        index,
        id,
        position: avatar.position,
        animation: avatar.currentAnimation || 'UNKNOWN',
        color: avatar.color,
      });
      index++;
    }
    return list;
  }
}

export const multiplayer = new MultiplayerManager();
