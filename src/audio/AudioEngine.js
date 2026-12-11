import { EventEmitter, eventBus, Events } from '../config/events.js';
import { NOTIFICATION_TYPE } from '../config/constants.js';
import { audioAutoplayStatus, audioUnlockedPromise } from '../config/env.js';
import { playlist, SFX_SOUNDS } from '../data/tracks.js';

const MUSIC_DEFAULT_VOLUME = 0.3;
const MUSIC_FADE_IN_MS = 2000;
const MUSIC_START_DELAY_SEC = 0.4;

class AudioContextProvider {
  static initSharedAudioContext() {
    if (AudioContextProvider.sharedAudioContext) return AudioContextProvider.sharedAudioContext;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API not supported in this browser');
    }
    AudioContextProvider.sharedAudioContext = new AudioCtx();
    return AudioContextProvider.sharedAudioContext;
  }

  static generateInstanceId() {
    return `sound_${++AudioContextProvider.instanceCounter}`;
  }

  static getSharedContext() {
    return AudioContextProvider.sharedAudioContext;
  }

  static disposeSharedContext() {
    const ctx = AudioContextProvider.sharedAudioContext;
    if (ctx && ctx.state !== 'closed') {
      ctx.close();
      AudioContextProvider.sharedAudioContext = null;
    }
  }
}
AudioContextProvider.sharedAudioContext = null;
AudioContextProvider.instanceCounter = 0;

function configureDelayNetwork(ctx, now) {
  const delay1 = ctx.createDelay(1);
  const delay2 = ctx.createDelay(1);
  const delay3 = ctx.createDelay(1);
  const delayGain1 = ctx.createGain();
  const delayGain2 = ctx.createGain();
  const delayGain3 = ctx.createGain();
  const reverbMix = ctx.createGain();

  delay1.delayTime.setValueAtTime(0.03, now);
  delay2.delayTime.setValueAtTime(0.06, now);
  delay3.delayTime.setValueAtTime(0.09, now);
  delayGain1.gain.setValueAtTime(0, now);
  delayGain2.gain.setValueAtTime(0, now);
  delayGain3.gain.setValueAtTime(0, now);
  reverbMix.gain.setValueAtTime(0, now);

  delay1.connect(delayGain1);
  delay2.connect(delayGain2);
  delay3.connect(delayGain3);
  delayGain1.connect(delay2);
  delayGain1.connect(reverbMix);
  delayGain2.connect(delay3);
  delayGain2.connect(reverbMix);
  delayGain3.connect(delay1);
  delayGain3.connect(reverbMix);

  return { delay1, delay2, delay3, delayGain1, delayGain2, delayGain3, reverbMix };
}

class NightClubFilter {
  constructor() {
    this.audioContext = null;
    this.filter = null;
    this.isEnabled = false;
    this.intensity = 0;
  }

  setContext(audioContext) {
    this.audioContext = audioContext;
  }

  createMasterNightClubFilter(input) {
    const ctx = this.audioContext;
    const now = ctx.currentTime;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(20000, now);
    lowpass.Q.setValueAtTime(1.2, now);

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(20, now);
    highpass.Q.setValueAtTime(0.8, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-50, now);
    compressor.knee.setValueAtTime(40, now);
    compressor.ratio.setValueAtTime(1, now);
    compressor.attack.setValueAtTime(0.001, now);
    compressor.release.setValueAtTime(0.1, now);

    const wetGain = ctx.createGain();
    const dryGain = ctx.createGain();
    const mixGain = ctx.createGain();
    const pumpGain = ctx.createGain();
    const makeupGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0, now);
    dryGain.gain.setValueAtTime(1, now);
    mixGain.gain.setValueAtTime(1, now);
    pumpGain.gain.setValueAtTime(1, now);
    makeupGain.gain.setValueAtTime(1, now);

    const delays = configureDelayNetwork(ctx, now);

    highpass.connect(lowpass);
    lowpass.connect(compressor);
    compressor.connect(delays.delay1);
    compressor.connect(pumpGain);
    delays.reverbMix.connect(pumpGain);
    pumpGain.connect(makeupGain);
    makeupGain.connect(wetGain);
    wetGain.connect(mixGain);

    return {
      input,
      dryPath: dryGain,
      wetPath: highpass,
      output: mixGain,
      lowpass,
      highpass,
      compressor,
      ...delays,
      pumpGain,
      makeupGain,
      wetGain,
      dryGain,
      mixGain,
    };
  }

  startPumpingEffect(intensity, startTime, durationSec) {
    if (!this.filter?.pumpGain) return;
    const rate = 2 + intensity * 2;
    const depth = intensity * 0.4;
    const endTime = startTime + durationSec;
    const period = 1 / rate;
    this.filter.pumpGain.gain.cancelScheduledValues(startTime);
    for (let t = startTime; t < endTime; t += period) {
      this.filter.pumpGain.gain.linearRampToValueAtTime(1 - depth, t + 0.05);
      this.filter.pumpGain.gain.exponentialRampToValueAtTime(1, t + period * 0.7);
    }
  }

  animateIntensity(intensity, durationMs, onComplete = null) {
    if (!this.filter || !this.audioContext) return;
    const now = this.audioContext.currentTime;
    const sec = durationMs / 1000;

    const lpFreq = 20000 - intensity * (20000 - 200);
    const hpFreq = 100 + intensity * (300 - 100);
    const compRatio = 1 + intensity * (20 - 1);
    const compThresh = -60 + intensity * (-6 - -60);

    this.filter.lowpass.frequency.exponentialRampToValueAtTime(Math.max(50, lpFreq), now + sec);
    this.filter.lowpass.Q.linearRampToValueAtTime(0.7 + intensity * 1.8, now + sec);
    this.filter.highpass.frequency.exponentialRampToValueAtTime(Math.max(20, hpFreq), now + sec);
    this.filter.highpass.Q.linearRampToValueAtTime(0.5 + intensity, now + sec);
    this.filter.compressor.ratio.setValueAtTime(compRatio, now + sec);
    this.filter.compressor.threshold.linearRampToValueAtTime(compThresh, now + sec);
    this.filter.delayGain1.gain.linearRampToValueAtTime(intensity * 0.4, now + sec);
    this.filter.delayGain2.gain.linearRampToValueAtTime(intensity * 0.3, now + sec);
    this.filter.delayGain3.gain.linearRampToValueAtTime(intensity * 0.2, now + sec);
    this.filter.reverbMix.gain.linearRampToValueAtTime(intensity * 0.7, now + sec);
    this.filter.pumpGain.gain.exponentialRampToValueAtTime(
      Math.max(0.1, 1 - intensity * 0.5),
      now + sec
    );
    this.filter.makeupGain.gain.exponentialRampToValueAtTime(1 + intensity * 2.5, now + sec);
    this.filter.wetGain.gain.linearRampToValueAtTime(intensity * 0.8, now + sec);
    this.filter.dryGain.gain.linearRampToValueAtTime(1 - intensity * 0.9, now + sec);

    if (intensity > 0.4) {
      this.startPumpingEffect(intensity, now, sec);
    }
    if (onComplete) {
      setTimeout(onComplete, durationMs);
    }
  }

  enable(inputNode, outputNode) {
    if (this.isEnabled || !this.audioContext) return;
    this.filter = this.createMasterNightClubFilter(inputNode);
    inputNode.disconnect();
    inputNode.connect(this.filter.dryPath);
    inputNode.connect(this.filter.wetPath);
    this.filter.dryPath.connect(this.filter.output);
    this.filter.output.connect(outputNode);
    this.isEnabled = true;
  }

  disable(inputNode, outputNode) {
    if (!this.filter || !this.isEnabled) return;
    try {
      inputNode.disconnect();
      inputNode.connect(outputNode);
      this.filter = null;
      this.isEnabled = false;
      this.intensity = 0;
    } catch (err) {
      console.warn('[NightClubFilter] Failed to disable filter graph:', err);
    }
  }
}

class AudioAssetStore {
  constructor() {
    this.rawArrayBuffers = new Map();
    this.decodedBuffers = new Map();
    this.streamUrls = new Map();
    this.mediaElements = new Map();
  }

  registerStream(key, url) {
    this.streamUrls.set(key, url);
    return { soundKey: key, url, streaming: true };
  }

  isStream(key) {
    return this.streamUrls.has(key);
  }

  async preloadRawSfx(key, url) {
    if (this.decodedBuffers.has(key) || this.rawArrayBuffers.has(key)) {
      return { soundKey: key, url, cached: true };
    }
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch audio: ${res.status}`);
    }
    this.rawArrayBuffers.set(key, await res.arrayBuffer());
    return { soundKey: key, url, cached: false };
  }

  async getDecodedBuffer(ctx, key) {
    if (this.decodedBuffers.has(key)) {
      return this.decodedBuffers.get(key);
    }
    const raw = this.rawArrayBuffers.get(key);
    if (!raw) return null;
    const copy = raw.slice(0);
    const decoded = await ctx.decodeAudioData(copy);
    this.decodedBuffers.set(key, decoded);
    this.rawArrayBuffers.delete(key);
    return decoded;
  }

  getOrCreateStreamNode(ctx, key) {
    const existing = this.mediaElements.get(key);
    if (existing) return existing;

    const url = this.streamUrls.get(key);
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'none';
    audio.src = url;
    const mediaNode = ctx.createMediaElementSource(audio);
    const entry = { audio, mediaNode };
    this.mediaElements.set(key, entry);
    return entry;
  }

  isRegistered(key) {
    return (
      this.streamUrls.has(key) ||
      this.decodedBuffers.has(key) ||
      this.rawArrayBuffers.has(key)
    );
  }

  getDuration(key) {
    const buf = this.decodedBuffers.get(key);
    if (buf) return buf.duration;
    const media = this.mediaElements.get(key);
    if (media && Number.isFinite(media.audio.duration)) {
      return media.audio.duration;
    }
    return 0;
  }
}

class SourceManager {
  constructor() {
    this.activeSources = new Map();
    this.nightclubEnabledSounds = new Set();
    this.nightclubEnabledSources = new Map();
  }

  registerRecord(record, nightclubBus, normalBus) {
    this.activeSources.set(record.sourceId, record);
    if (record.isNightclubEnabled) {
      record.gainNode.connect(nightclubBus);
      this.nightclubEnabledSources.set(record.sourceId, true);
    } else {
      record.gainNode.connect(normalBus);
    }
    return record;
  }

  removeSource(sourceId) {
    const record = this.activeSources.get(sourceId);
    if (record) {
      this.activeSources.delete(sourceId);
      if (record.isNightclubEnabled) {
        this.nightclubEnabledSources.delete(sourceId);
      }
    }
    return record;
  }

  stopRecord(rec) {
    if (rec.delayTimer != null) {
      clearTimeout(rec.delayTimer);
      rec.delayTimer = null;
    }
    if (rec.isStream) {
      try {
        rec.audioElement.pause();
        if (rec.onEndedHandler) {
          rec.audioElement.removeEventListener('ended', rec.onEndedHandler);
          rec.onEndedHandler = null;
        }
        rec.mediaNode.disconnect(rec.gainNode);
      } catch (err) {
        console.debug('[SourceManager] Stream source already stopped:', rec.sourceId, err);
      }
      return;
    }
    try {
      rec.source.stop();
    } catch (err) {
      console.debug('[SourceManager] Buffer source already stopped:', rec.sourceId, err);
    }
  }

  stopSources(soundKey = null, sourceId = null) {
    const stopped = [];
    if (sourceId) {
      const rec = this.activeSources.get(sourceId);
      if (rec) {
        this.stopRecord(rec);
        stopped.push(this.removeSource(sourceId));
      }
      return stopped;
    }

    for (const [id, rec] of [...this.activeSources.entries()]) {
      if (!soundKey || rec.soundKey === soundKey) {
        this.stopRecord(rec);
        stopped.push(this.removeSource(id));
      }
    }
    return stopped;
  }

  getActiveSources(soundKey = null) {
    const list = Array.from(this.activeSources.values());
    return soundKey ? list.filter((rec) => rec.soundKey === soundKey) : list;
  }

  enableNightclubForSound(key) {
    this.nightclubEnabledSounds.add(key);
  }

  get totalActiveSources() {
    return this.activeSources.size;
  }
}

class VolumeManager {
  constructor(sourceManager) {
    this.sourceManager = sourceManager;
  }

  forEachMatching(soundKey, sourceId, fn) {
    if (sourceId) {
      const rec = this.sourceManager.activeSources.get(sourceId);
      if (rec) fn(rec, sourceId);
      return;
    }
    for (const [id, rec] of this.sourceManager.activeSources.entries()) {
      if (!soundKey || rec.soundKey === soundKey) fn(rec, id);
    }
  }

  setVolume(ctx, volume, soundKey = null, sourceId = null) {
    const clamped = Math.max(0, Math.min(1, volume));
    this.forEachMatching(soundKey, sourceId, (rec) => {
      rec.gainNode.gain.setValueAtTime(clamped, ctx.currentTime);
    });
  }

  fadeIn(ctx, durationMs = 1000, targetVolume = 1, soundKey = null, sourceId = null) {
    const clamped = Math.max(0, Math.min(1, targetVolume));
    const now = ctx.currentTime;
    const sec = durationMs / 1000;
    this.forEachMatching(soundKey, sourceId, (rec) => {
      rec.gainNode.gain.setValueAtTime(0, now);
      rec.gainNode.gain.linearRampToValueAtTime(clamped, now + sec);
    });
  }

  fadeOut(ctx, durationMs = 1000, stopAfter = true, soundKey = null, sourceId = null) {
    const now = ctx.currentTime;
    const sec = durationMs / 1000;
    const fadedIds = [];
    this.forEachMatching(soundKey, sourceId, (rec, id) => {
      rec.gainNode.gain.linearRampToValueAtTime(0, now + sec);
      fadedIds.push(id);
    });

    if (stopAfter && fadedIds.length > 0) {
      setTimeout(() => {
        for (let i = 0; i < fadedIds.length; i++) {
          this.sourceManager.stopSources(null, fadedIds[i]);
        }
      }, durationMs);
    }
  }
}

class SoundHandle extends EventEmitter {
  constructor(record, engine) {
    super();
    this.sourceId = record.sourceId;
    this.soundKey = record.soundKey;
    this.source = record.source || record.audioElement;
    this.gainNode = record.gainNode;
    this.scheduledStartTime = record.scheduledStartTime;
    this.offset = record.offset;
    this.isStream = Boolean(record.isStream);
    this.soundInstance = engine;
  }

  getPlaybackPosition() {
    if (this.isStream && this.source) {
      return this.source.currentTime || 0;
    }
    const ctx = this.soundInstance._audioContext;
    if (!ctx) return this.offset || 0;
    return Math.max(0, (this.offset || 0) + Math.max(0, ctx.currentTime - this.scheduledStartTime));
  }

  stop() {
    this.soundInstance.stop(null, this.sourceId);
    return this;
  }
}

export class SoundEngine extends EventEmitter {
  constructor() {
    super();
    this._audioContext = null;
    this.masterGainNode = null;
    this.nightclubGainNode = null;
    this.normalGainNode = null;
    this.store = new AudioAssetStore();
    this.sourceManager = new SourceManager();
    this.volumeManager = new VolumeManager(this.sourceManager);
    this.nightClubFilter = new NightClubFilter();
    this.instanceId = AudioContextProvider.generateInstanceId();
  }

  // 延迟按需初始化 AudioContext 与总线图，避免页面冷启动触发自动播放策略告警
  ensureContext() {
    if (this._audioContext) return this._audioContext;
    const ctx = AudioContextProvider.initSharedAudioContext();
    if (!ctx) return null;

    this._audioContext = ctx;
    this.nightClubFilter.setContext(ctx);
    this.masterGainNode = ctx.createGain();
    this.nightclubGainNode = ctx.createGain();
    this.normalGainNode = ctx.createGain();
    this.nightclubGainNode.connect(this.masterGainNode);
    this.normalGainNode.connect(this.masterGainNode);
    this.masterGainNode.connect(ctx.destination);
    return ctx;
  }

  get audioContext() {
    return this.ensureContext();
  }

  async play(soundKey, options = {}) {
    if (audioAutoplayStatus.requiresUserGesture) {
      await audioUnlockedPromise;
      audioAutoplayStatus.requiresUserGesture = false;
    }
    if (!this.store.isRegistered(soundKey)) {
      const error = new Error(`Sound '${soundKey}' not loaded. Call preload() first.`);
      this.emit('error', { error, soundKey });
      return null;
    }

    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch((err) => {
        console.debug('[SoundEngine] AudioContext resume deferred:', err);
      });
    }
    if (options.stopOthers) {
      this.stop(soundKey);
    }

    if (this.store.isStream(soundKey)) {
      return this._playStreamTrack(ctx, soundKey, options);
    }
    return this._playBufferSfx(ctx, soundKey, options);
  }

  _playStreamTrack(ctx, soundKey, options) {
    const sourceId = `${soundKey}_${Date.now()}_${Math.random()}`;
    const { audio, mediaNode } = this.store.getOrCreateStreamNode(ctx, soundKey);
    const gainNode = ctx.createGain();
    const vol = options.volume !== undefined ? options.volume : 1;
    gainNode.gain.setValueAtTime(Math.max(0, Math.min(1, vol)), ctx.currentTime);
    mediaNode.connect(gainNode);

    const record = {
      isStream: true,
      audioElement: audio,
      mediaNode,
      gainNode,
      soundKey,
      sourceId,
      startTime: ctx.currentTime,
      scheduledStartTime: ctx.currentTime + (options.delay || 0),
      offset: options.offset || 0,
      loopCount: 0,
      options: { ...options },
      isNightclubEnabled: this.sourceManager.nightclubEnabledSounds.has(soundKey),
      delayTimer: null,
      onEndedHandler: null,
    };

    this.sourceManager.registerRecord(record, this.nightclubGainNode, this.normalGainNode);
    const handle = new SoundHandle(record, this);
    record.sourceEmitter = handle;

    // 使用原生 ended 事件驱动循环与切歌，零 setInterval 轮询
    audio.loop = false;
    record.onEndedHandler = () => {
      if (!this.sourceManager.activeSources.has(sourceId)) return;
      if (options.loop) {
        record.loopCount++;
        const payload = { soundKey, sourceId, loopCount: record.loopCount };
        this.emit('loop', payload);
        handle.emit('loop', payload);
        if (this.sourceManager.activeSources.has(sourceId)) {
          audio.currentTime = 0;
          audio.play().catch((err) => {
            console.warn('[SoundEngine] Stream loop replay failed:', soundKey, err);
          });
        }
      } else {
        const payload = { soundKey, sourceId };
        this.emit('ended', payload);
        handle.emit('ended', payload);
        this.sourceManager.removeSource(sourceId);
      }
    };
    audio.addEventListener('ended', record.onEndedHandler);

    const startPlayback = () => {
      if (!this.sourceManager.activeSources.has(sourceId)) return;
      try {
        if (options.offset > 0) {
          audio.currentTime = options.offset;
        } else {
          audio.currentTime = 0;
        }
      } catch (err) {
        console.debug('[SoundEngine] Unable to seek stream before metadata loaded:', err);
      }
      audio.play().catch((err) => {
        console.warn('[SoundEngine] Stream playback blocked or failed:', soundKey, err);
      });
    };

    const delayMs = Math.max(0, (options.delay || 0) * 1000);
    if (delayMs > 0) {
      record.delayTimer = setTimeout(() => {
        record.delayTimer = null;
        startPlayback();
      }, delayMs);
    } else {
      startPlayback();
    }

    const payload = {
      soundKey,
      sourceId,
      volume: vol,
      loop: Boolean(options.loop),
      delay: options.delay || 0,
      offset: options.offset || 0,
      totalActiveSources: this.sourceManager.totalActiveSources,
    };
    this.emit('play', payload);
    handle.emit('play', payload);
    return handle;
  }

  async _playBufferSfx(ctx, soundKey, options) {
    const buffer = await this.store.getDecodedBuffer(ctx, soundKey);
    if (!buffer) return null;

    const sourceId = `${soundKey}_${Date.now()}_${Math.random()}`;
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();
    source.buffer = buffer;
    source.loop = Boolean(options.loop);
    source.connect(gainNode);

    const vol = options.volume !== undefined ? options.volume : 1;
    gainNode.gain.setValueAtTime(Math.max(0, Math.min(1, vol)), ctx.currentTime);

    const scheduledStartTime = ctx.currentTime + (options.delay || 0);
    const offset = options.offset || 0;
    const record = {
      isStream: false,
      source,
      gainNode,
      soundKey,
      sourceId,
      startTime: scheduledStartTime,
      scheduledStartTime,
      offset,
      loopCount: 0,
      options: { ...options },
      isNightclubEnabled: this.sourceManager.nightclubEnabledSounds.has(soundKey),
    };

    this.sourceManager.registerRecord(record, this.nightclubGainNode, this.normalGainNode);
    const handle = new SoundHandle(record, this);
    record.sourceEmitter = handle;

    source.onended = () => {
      if (!this.sourceManager.activeSources.has(sourceId)) return;
      const payload = { soundKey, sourceId };
      this.emit('ended', payload);
      handle.emit('ended', payload);
      this.sourceManager.removeSource(sourceId);
    };

    try {
      if (options.duration !== undefined) {
        source.start(scheduledStartTime, offset, options.duration);
      } else if (offset > 0) {
        source.start(scheduledStartTime, offset);
      } else {
        source.start(scheduledStartTime);
      }
      const payload = {
        soundKey,
        sourceId,
        volume: vol,
        loop: Boolean(options.loop),
        delay: options.delay || 0,
        offset,
        duration: buffer.duration,
        totalActiveSources: this.sourceManager.totalActiveSources,
      };
      this.emit('play', payload);
      handle.emit('play', payload);
      return handle;
    } catch (error) {
      this.sourceManager.removeSource(sourceId);
      throw error;
    }
  }

  stop(soundKey = null, sourceId = null) {
    const stopped = this.sourceManager.stopSources(soundKey, sourceId);
    for (const rec of stopped) {
      const payload = { soundKey: rec.soundKey, sourceId: rec.sourceId };
      this.emit('stop', payload);
      if (rec.sourceEmitter) rec.sourceEmitter.emit('stop', payload);
    }
    if (stopped.length > 0) {
      this.emit('stopall', {
        stoppedCount: stopped.length,
        totalRemaining: this.sourceManager.totalActiveSources,
      });
    }
    return this;
  }

  setNightClub(intensity = 1, durationMs = 2000) {
    if (!this._audioContext) return this;
    const clamped = Math.max(0, Math.min(1, intensity));
    const wasEnabled = this.nightClubFilter.isEnabled;
    const enable = clamped > 0;

    if (!wasEnabled && enable) {
      this.nightClubFilter.enable(this.nightclubGainNode, this.masterGainNode);
    }
    if (wasEnabled && !enable) {
      this.nightClubFilter.animateIntensity(clamped, durationMs, () => {
        this.nightClubFilter.disable(this.nightclubGainNode, this.masterGainNode);
      });
    } else {
      this.nightClubFilter.animateIntensity(clamped, durationMs);
      this.nightClubFilter.intensity = clamped;
    }
    return this;
  }

  enableNightClub(intensity = 1, durationMs = 2000) {
    return this.setNightClub(intensity, durationMs);
  }

  disableNightClub(durationMs = 2000) {
    return this.setNightClub(0, durationMs);
  }

  get nightClubMode() {
    return this.nightClubFilter.isEnabled;
  }

  get nightClubStrength() {
    return this.nightClubFilter.intensity;
  }

  async preload(key, localUrl, nightclub = false, options = {}) {
    try {
      this.emit('loadstart', { soundKey: key, URL: localUrl, nightclub });
      // 长音乐默认走流式 <audio> + MediaElementAudioSourceNode，零 PCM 解码阻塞
      const useStream = options.streaming ?? nightclub;
      const info = useStream
        ? this.store.registerStream(key, localUrl)
        : await this.store.preloadRawSfx(key, localUrl);

      if (nightclub) {
        this.sourceManager.enableNightclubForSound(key);
      }
      this.emit('loaded', { ...info, nightclub });
      return true;
    } catch (error) {
      this.emit('error', { error, soundKey: key, URL: localUrl });
      return false;
    }
  }

  setVolume(vol, soundKey = null, sourceId = null) {
    if (!this._audioContext) return this;
    this.volumeManager.setVolume(this._audioContext, vol, soundKey, sourceId);
    return this;
  }

  setMasterVolume(vol) {
    if (!this._audioContext) return this;
    const clamped = Math.max(0, Math.min(1, vol));
    this.masterGainNode.gain.setValueAtTime(clamped, this._audioContext.currentTime);
    return this;
  }

  fadeIn(durationMs = 1000, targetVolume = 1, soundKey = null, sourceId = null) {
    if (!this._audioContext) return this;
    this.volumeManager.fadeIn(this._audioContext, durationMs, targetVolume, soundKey, sourceId);
    return this;
  }

  fadeOut(durationMs = 1000, stopAfter = true, soundKey = null, sourceId = null) {
    if (!this._audioContext) return this;
    this.volumeManager.fadeOut(this._audioContext, durationMs, stopAfter, soundKey, sourceId);
    return this;
  }

  getActiveSources(key = null) {
    return this.sourceManager.getActiveSources(key);
  }

  getDuration(key) {
    return this.store.getDuration(key);
  }
}

class AudioManager {
  constructor() {
    this.sound = new SoundEngine();
    this.paused = true;
    this.pausePromise = new Promise((resolve) => {
      this.resolvePause = resolve;
    });
    this.pausedSounds = new Map();
    this.pausedMainMusic = null;
    this.mainMusic = null;
    this.wasNightClubActive = false;
    this.previousNightClubIntensity = 0;
    this.setNextTrackEvent = this.setNextTrack.bind(this);
    this.setupEventListeners();
  }

  setupEventListeners() {
    eventBus.on(Events.NIGHTCLUB_TOGGLE, this.toggleNightClub.bind(this));
    eventBus.on(Events.VISIBILITY, (visible) => {
      if (visible) {
        this.resumeAllSounds();
      } else {
        this.pauseAllSounds();
      }
    });
    eventBus.on(Events.SOUND_TOGGLE, (enabled) => {
      this.handleSoundToggle(enabled);
    });
  }

  async handleSoundToggle(enabled) {
    if (enabled) {
      if (!this.mainMusic) {
        if (this.pausedMainMusic) {
          const offset =
            this.pausedMainMusic.soundDuration > 0
              ? this.pausedMainMusic.playbackPosition % this.pausedMainMusic.soundDuration
              : this.pausedMainMusic.playbackPosition;
          this.mainMusic = await this.sound.play(this.pausedMainMusic.soundKey, {
            volume: this.pausedMainMusic.volume,
            loop: true,
            offset,
          });
          if (this.mainMusic) {
            this.mainMusic.on('loop', this.setNextTrackEvent);
          }
          this.pausedMainMusic = null;
        } else {
          await this.resumeAllSounds();
        }
      }
      if (this.resolvePause != null) this.resolvePause();
      this.resolvePause = null;
      this.pausePromise = null;
      return;
    }

    this.pausePromise = new Promise((resolve) => {
      this.resolvePause = resolve;
    });
    if (this.mainMusic) {
      this.pausedMainMusic = {
        soundKey: this.mainMusic.soundKey,
        volume: this.mainMusic.gainNode.gain.value || MUSIC_DEFAULT_VOLUME,
        loop: true,
        playbackPosition: this.mainMusic.getPlaybackPosition(),
        soundDuration: this.sound.getDuration(this.mainMusic.soundKey),
      };
      this.mainMusic.off('loop', this.setNextTrackEvent);
      this.mainMusic.stop();
      this.mainMusic = null;
    }
  }

  async pauseAllSounds() {
    const active = this.sound.getActiveSources();
    if (active.length === 0) return;

    this.pausedSounds.clear();
    for (const rec of active) {
      const pos = rec.sourceEmitter ? rec.sourceEmitter.getPlaybackPosition() : 0;
      const duration = this.sound.getDuration(rec.soundKey);
      this.pausedSounds.set(rec.sourceId, {
        soundKey: rec.soundKey,
        volume: rec.gainNode.gain.value || MUSIC_DEFAULT_VOLUME,
        loop: Boolean(rec.options.loop),
        originalOptions: rec.options,
        playbackPosition: pos,
        soundDuration: duration,
      });
    }
    this.wasNightClubActive = this.sound.nightClubMode;
    this.previousNightClubIntensity = this.sound.nightClubStrength;
    this.sound.stop();
    if (this.wasNightClubActive) {
      this.sound.disableNightClub(0);
    }
  }

  async resumeAllSounds() {
    if (this.pausedSounds.size === 0) return;
    if (this.wasNightClubActive) {
      this.sound.enableNightClub(this.previousNightClubIntensity, 1000);
    }
    for (const [, rec] of this.pausedSounds.entries()) {
      try {
        const opts = { ...rec.originalOptions };
        delete opts.delay;
        if (rec.loop) {
          const offset =
            rec.soundDuration > 0 ? rec.playbackPosition % rec.soundDuration : rec.playbackPosition;
          this.mainMusic = await this.sound.play(rec.soundKey, {
            ...opts,
            volume: rec.volume,
            loop: true,
            offset,
          });
          if (this.mainMusic) {
            this.mainMusic.on('loop', this.setNextTrackEvent);
          }
        } else if (rec.soundDuration === 0 || rec.playbackPosition < rec.soundDuration) {
          await this.sound.play(rec.soundKey, {
            ...opts,
            volume: rec.volume,
            loop: false,
            offset: rec.playbackPosition,
          });
        }
      } catch (err) {
        console.warn('[AudioManager] Failed to resume sound:', rec.soundKey, err);
      }
    }
    this.pausedSounds.clear();
    this.wasNightClubActive = false;
    this.previousNightClubIntensity = 0;
  }

  async play() {
    const track = playlist.currentTrack;
    const handle = await this.sound.play(track.name, {
      loop: true,
      volume: 0,
      delay: MUSIC_START_DELAY_SEC,
    });
    if (!handle) return;
    this.sound.fadeIn(MUSIC_FADE_IN_MS, MUSIC_DEFAULT_VOLUME, null, handle.sourceId);
    eventBus.emit(Events.SOUND_TOGGLE, true);
    handle.on('loop', this.setNextTrackEvent);
    eventBus.emit(Events.NOTIFICATION, {
      type: NOTIFICATION_TYPE.MUSIC,
      text: track.text,
    });
    this.mainMusic = handle;
  }

  async setNextTrack(event, force = false, customTrack = null) {
    if (force !== true && !(this.mainMusic && event?.sourceId === this.mainMusic.sourceId)) {
      return;
    }
    if (this.pausePromise != null) {
      await this.pausePromise;
    }
    if (this.mainMusic) {
      this.mainMusic.off('loop', this.setNextTrackEvent);
      this.mainMusic.stop();
      this.mainMusic = null;
    }
    const next = customTrack == null ? playlist.nextTrack() : customTrack;
    await this.sound.preload(next.name, next.url, true, { streaming: true });
    this.mainMusic = await this.sound.play(next.name, {
      loop: true,
      volume: 0,
      delay: MUSIC_START_DELAY_SEC,
    });
    if (this.mainMusic) {
      this.sound.fadeIn(MUSIC_FADE_IN_MS, MUSIC_DEFAULT_VOLUME, null, this.mainMusic.sourceId);
      this.mainMusic.on('loop', this.setNextTrackEvent);
    }
    eventBus.emit(Events.NOTIFICATION, {
      type: NOTIFICATION_TYPE.MUSIC,
      text: next.text,
    });
  }

  setNightClub(intensity = 1, durationMs = 2000) {
    this.sound.setNightClub(intensity, durationMs);
    return this;
  }

  toggleNightClub(intensity = 1, durationMs = 2000) {
    const next = this.sound.nightClubMode ? 0 : intensity;
    return this.setNightClub(next, durationMs);
  }

  async preload() {
    const track = playlist.currentTrack;
    // BGM 走流式注册不占用首屏网络与 PCM 解码时间；仅预拉取合计约 10KB 的 5 个短 SFX
    await Promise.all([
      this.sound.preload(track.name, track.url, true, { streaming: true }),
      this.sound.preload('notification', SFX_SOUNDS.notification, false, { streaming: false }),
      this.sound.preload('hi', SFX_SOUNDS.hi, false, { streaming: false }),
      this.sound.preload('jump', SFX_SOUNDS.jump, false, { streaming: false }),
      this.sound.preload('hover', SFX_SOUNDS.hover, false, { streaming: false }),
      this.sound.preload('text', SFX_SOUNDS.text, false, { streaming: false }),
    ]);

    eventBus.on(Events.WAVING, () => {
      this.sound.play('hi', { loop: false, volume: 0.15 }).catch((err) => {
        console.debug('[AudioManager] SFX hi skipped:', err);
      });
    });
    eventBus.on(Events.JUMP, () => {
      this.sound.play('jump', { loop: false, volume: 0.15 }).catch((err) => {
        console.debug('[AudioManager] SFX jump skipped:', err);
      });
    });
    eventBus.on(Events.HOVER, () => {
      this.sound.play('hover', { loop: false, volume: 1.4 }).catch((err) => {
        console.debug('[AudioManager] SFX hover skipped:', err);
      });
    });
    eventBus.on(Events.TEXT, () => {
      this.sound.play('text', { loop: false, volume: 0.8 }).catch((err) => {
        console.debug('[AudioManager] SFX text skipped:', err);
      });
    });
  }
}

export const audioManager = new AudioManager();
