import { EventEmitter, eventBus, Events } from '../config/events.js';
import { NOTIFICATION_TYPE } from '../config/constants.js';
import { audioAutoplayStatus, audioUnlockedPromise } from '../config/env.js';
import { playlist, SFX_SOUNDS } from '../data/tracks.js';

class AudioContextProvider {
  static initSharedAudioContext() {
    if (AudioContextProvider.sharedAudioContext) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API not supported in this browser');
    }
    AudioContextProvider.sharedAudioContext = new AudioCtx();
    AudioContextProvider.instanceCounter = 0;
  }

  static generateInstanceId() {
    return `sound_${++AudioContextProvider.instanceCounter || 1}`;
  }

  static getSharedContext() {
    return AudioContextProvider.sharedAudioContext;
  }

  static disposeSharedContext() {
    if (
      AudioContextProvider.sharedAudioContext &&
      AudioContextProvider.sharedAudioContext.state !== 'closed'
    ) {
      AudioContextProvider.sharedAudioContext.close();
      AudioContextProvider.sharedAudioContext = null;
    }
  }
}
AudioContextProvider.sharedAudioContext = null;
AudioContextProvider.instanceCounter = 0;

class NightClubFilter {
  constructor(audioContext) {
    this.audioContext = audioContext;
    this.filter = null;
    this.isEnabled = false;
    this.intensity = 0;
  }

  createMasterNightClubFilter(input) {
    const ctx = this.audioContext;
    const now = ctx.currentTime;

    const lowpass = ctx.createBiquadFilter();
    const highpass = ctx.createBiquadFilter();
    const compressor = ctx.createDynamicsCompressor();
    const wetGain = ctx.createGain();
    const dryGain = ctx.createGain();
    const mixGain = ctx.createGain();
    const delay1 = ctx.createDelay(1);
    const delay2 = ctx.createDelay(1);
    const delay3 = ctx.createDelay(1);
    const delayGain1 = ctx.createGain();
    const delayGain2 = ctx.createGain();
    const delayGain3 = ctx.createGain();
    const reverbMix = ctx.createGain();
    const pumpGain = ctx.createGain();
    const makeupGain = ctx.createGain();

    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(20000, now);
    lowpass.Q.setValueAtTime(1.2, now);

    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(20, now);
    highpass.Q.setValueAtTime(0.8, now);

    compressor.threshold.setValueAtTime(-50, now);
    compressor.knee.setValueAtTime(40, now);
    compressor.ratio.setValueAtTime(1, now);
    compressor.attack.setValueAtTime(0.001, now);
    compressor.release.setValueAtTime(0.1, now);

    delay1.delayTime.setValueAtTime(0.03, now);
    delay2.delayTime.setValueAtTime(0.06, now);
    delay3.delayTime.setValueAtTime(0.09, now);
    delayGain1.gain.setValueAtTime(0, now);
    delayGain2.gain.setValueAtTime(0, now);
    delayGain3.gain.setValueAtTime(0, now);
    reverbMix.gain.setValueAtTime(0, now);
    wetGain.gain.setValueAtTime(0, now);
    dryGain.gain.setValueAtTime(1, now);
    mixGain.gain.setValueAtTime(1, now);
    pumpGain.gain.setValueAtTime(1, now);
    makeupGain.gain.setValueAtTime(1, now);

    delay1.connect(delayGain1);
    delay2.connect(delayGain2);
    delay3.connect(delayGain3);
    delayGain1.connect(delay2);
    delayGain1.connect(reverbMix);
    delayGain2.connect(delay3);
    delayGain2.connect(reverbMix);
    delayGain3.connect(delay1);
    delayGain3.connect(reverbMix);

    highpass.connect(lowpass);
    lowpass.connect(compressor);
    compressor.connect(delay1);
    compressor.connect(pumpGain);
    reverbMix.connect(pumpGain);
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
      delay1,
      delay2,
      delay3,
      delayGain1,
      delayGain2,
      delayGain3,
      reverbMix,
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
    if (!this.filter) return;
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
    if (this.isEnabled) return;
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

class AudioBufferLoader {
  constructor(audioContext) {
    this.audioContext = audioContext;
    this.audioBuffers = new Map();
    this.loadedSounds = new Set();
  }

  async preload(key, url) {
    if (this.audioBuffers.has(key)) {
      return {
        soundKey: key,
        url,
        duration: this.audioBuffers.get(key).duration,
        cached: true,
      };
    }

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch audio: ${res.status}`);
    }
    const buf = await res.arrayBuffer();
    const decoded = await this.audioContext.decodeAudioData(buf);
    this.audioBuffers.set(key, decoded);
    this.loadedSounds.add(key);

    return {
      soundKey: key,
      url,
      duration: decoded.duration,
      sampleRate: decoded.sampleRate,
      cached: false,
    };
  }

  getBuffer(key) {
    return this.audioBuffers.get(key);
  }

  isLoaded(key) {
    return this.audioBuffers.has(key);
  }

  getDuration(key) {
    const buf = this.audioBuffers.get(key);
    return buf ? buf.duration : 0;
  }

  unload(key = null) {
    if (key) {
      this.audioBuffers.delete(key);
      this.loadedSounds.delete(key);
      return [key];
    }
    const all = Array.from(this.loadedSounds);
    this.audioBuffers.clear();
    this.loadedSounds.clear();
    return all;
  }

  getLoadedSounds() {
    return Array.from(this.loadedSounds);
  }

  get totalLoadedSounds() {
    return this.audioBuffers.size;
  }
}

class SourceManager {
  constructor() {
    this.activeSources = new Map();
    this.nightclubEnabledSounds = new Set();
    this.nightclubEnabledSources = new Map();
  }

  createSource(ctx, soundKey, sourceId, buffer, options = {}) {
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();
    source.buffer = buffer;
    source.connect(gainNode);
    if (options.loop) source.loop = true;

    const vol = options.volume !== undefined ? options.volume : 1;
    gainNode.gain.setValueAtTime(Math.max(0, Math.min(1, vol)), ctx.currentTime);

    const scheduledStartTime = ctx.currentTime + (options.delay || 0);
    const offset = options.offset || 0;
    const record = {
      source,
      gainNode,
      soundKey,
      sourceId,
      startTime: scheduledStartTime,
      scheduledStartTime,
      offset,
      loopCount: 0,
      options: { ...options },
      isNightclubEnabled: this.nightclubEnabledSounds.has(soundKey),
    };
    this.activeSources.set(sourceId, record);
    return record;
  }

  connectSource(record, nightclubBus, normalBus) {
    if (record.isNightclubEnabled) {
      record.gainNode.connect(nightclubBus);
      this.nightclubEnabledSources.set(record.sourceId, true);
    } else {
      record.gainNode.connect(normalBus);
    }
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

  stopSources(soundKey = null, sourceId = null) {
    const stopped = [];
    if (sourceId) {
      const rec = this.activeSources.get(sourceId);
      if (rec) {
        try {
          rec.source.stop();
        } catch (err) {
          console.debug('[SourceManager] Source already stopped:', sourceId, err);
        }
        stopped.push(this.removeSource(sourceId));
      }
    } else if (soundKey) {
      for (const [id, rec] of this.activeSources.entries()) {
        if (rec.soundKey === soundKey) {
          try {
            rec.source.stop();
          } catch (err) {
            console.debug('[SourceManager] Source already stopped:', id, err);
          }
          stopped.push(this.removeSource(id));
        }
      }
    } else {
      for (const [, rec] of this.activeSources.entries()) {
        try {
          rec.source.stop();
        } catch (err) {
          console.debug('[SourceManager] Source already stopped:', rec.sourceId, err);
        }
        stopped.push(rec);
      }
      this.activeSources.clear();
      this.nightclubEnabledSources.clear();
    }
    return stopped;
  }

  getActiveSources(soundKey = null) {
    const list = Array.from(this.activeSources.values());
    return soundKey ? list.filter((rec) => rec.soundKey === soundKey) : list;
  }

  isPlaying(soundKey = null, sourceId = null) {
    if (sourceId) return this.activeSources.has(sourceId);
    if (soundKey) {
      return Array.from(this.activeSources.values()).some((rec) => rec.soundKey === soundKey);
    }
    return this.activeSources.size > 0;
  }

  enableNightclubForSound(key) {
    this.nightclubEnabledSounds.add(key);
  }

  disableNightclubForSound(key) {
    this.nightclubEnabledSounds.delete(key);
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
    } else if (soundKey) {
      for (const [id, rec] of this.sourceManager.activeSources.entries()) {
        if (rec.soundKey === soundKey) fn(rec, id);
      }
    } else {
      for (const [id, rec] of this.sourceManager.activeSources.entries()) {
        fn(rec, id);
      }
    }
  }

  setVolume(ctx, volume, soundKey = null, sourceId = null) {
    const clamped = Math.max(0, Math.min(1, volume));
    let changedCount = 0;
    this.forEachMatching(soundKey, sourceId, (rec) => {
      rec.gainNode.gain.setValueAtTime(clamped, ctx.currentTime);
      changedCount++;
    });
    return { volume: clamped, changedCount };
  }

  fadeIn(ctx, durationMs = 1000, targetVolume = 1, soundKey = null, sourceId = null) {
    const clamped = Math.max(0, Math.min(1, targetVolume));
    const now = ctx.currentTime;
    const sec = durationMs / 1000;
    let fadedCount = 0;
    this.forEachMatching(soundKey, sourceId, (rec) => {
      rec.gainNode.gain.setValueAtTime(0, now);
      rec.gainNode.gain.linearRampToValueAtTime(clamped, now + sec);
      fadedCount++;
    });
    return { fadedCount, targetVolume: clamped, duration: durationMs };
  }

  fadeOut(ctx, durationMs = 1000, stopAfter = true, soundKey = null, sourceId = null) {
    const now = ctx.currentTime;
    const sec = durationMs / 1000;
    let fadedCount = 0;
    const fadedSources = [];
    this.forEachMatching(soundKey, sourceId, (rec, id) => {
      rec.gainNode.gain.linearRampToValueAtTime(0, now + sec);
      fadedCount++;
      fadedSources.push({ sourceInfo: rec, id });
    });

    if (stopAfter) {
      setTimeout(() => {
        for (const { sourceInfo, id } of fadedSources) {
          if (this.sourceManager.activeSources.has(id)) {
            try {
              sourceInfo.source.stop();
            } catch (err) {
              console.debug('[VolumeManager] Source already stopped during fadeOut:', id, err);
            }
            this.sourceManager.removeSource(id);
          }
        }
      }, durationMs);
    }
    return { fadedCount, fadedSources, duration: durationMs };
  }

  fadeTo(ctx, targetVolume, durationMs = 1000, soundKey = null, sourceId = null) {
    const clamped = Math.max(0, Math.min(1, targetVolume));
    const now = ctx.currentTime;
    const sec = durationMs / 1000;
    let fadedCount = 0;
    this.forEachMatching(soundKey, sourceId, (rec) => {
      rec.gainNode.gain.setValueAtTime(rec.gainNode.gain.value, now);
      rec.gainNode.gain.linearRampToValueAtTime(clamped, now + sec);
      fadedCount++;
    });
    return { fadedCount, targetVolume: clamped, duration: durationMs };
  }

  getVolume(sourceId) {
    const rec = this.sourceManager.activeSources.get(sourceId);
    return rec ? rec.gainNode.gain.value : 0;
  }
}

class SoundHandle extends EventEmitter {
  constructor(sourceId, soundKey, source, gainNode, scheduledStartTime, offset, engine) {
    super();
    this.sourceId = sourceId;
    this.soundKey = soundKey;
    this.source = source;
    this.gainNode = gainNode;
    this.scheduledStartTime = scheduledStartTime;
    this.offset = offset;
    this.soundInstance = engine;
  }

  stop() {
    this.soundInstance.stop(null, this.sourceId);
    return this;
  }
}

export class SoundEngine extends EventEmitter {
  constructor() {
    super();
    if (!AudioContextProvider.sharedAudioContext) {
      AudioContextProvider.initSharedAudioContext();
    }
    this.audioContext = AudioContextProvider.sharedAudioContext;
    this.loader = new AudioBufferLoader(this.audioContext);
    this.sourceManager = new SourceManager();
    this.volumeManager = new VolumeManager(this.sourceManager);
    this.nightClubFilter = new NightClubFilter(this.audioContext);

    this.masterGainNode = this.audioContext.createGain();
    this.nightclubGainNode = this.audioContext.createGain();
    this.normalGainNode = this.audioContext.createGain();

    this.nightclubGainNode.connect(this.masterGainNode);
    this.normalGainNode.connect(this.masterGainNode);
    this.masterGainNode.connect(this.audioContext.destination);

    this.instanceId = AudioContextProvider.generateInstanceId();
  }

  async play(soundKey, options = {}) {
    if (audioAutoplayStatus.requiresUserGesture) {
      await audioUnlockedPromise;
      audioAutoplayStatus.requiresUserGesture = false;
    }
    if (!this.loader.isLoaded(soundKey)) {
      const error = new Error(`Sound '${soundKey}' not loaded. Call preload() first.`);
      this.emit('error', { error, soundKey });
      return null;
    }
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch(() => {});
    }
    if (options.stopOthers) {
      this.stop(soundKey);
    }

    const sourceId = `${soundKey}_${Date.now()}_${Math.random()}`;
    const buffer = this.loader.getBuffer(soundKey);
    const rec = this.sourceManager.createSource(this.audioContext, soundKey, sourceId, buffer, options);
    this.sourceManager.connectSource(rec, this.nightclubGainNode, this.normalGainNode);

    const handle = new SoundHandle(
      sourceId,
      soundKey,
      rec.source,
      rec.gainNode,
      rec.scheduledStartTime,
      rec.offset,
      this
    );
    rec.sourceEmitter = handle;

    rec.source.onended = () => {
      if (rec.source.loop && this.sourceManager.activeSources.has(sourceId)) {
        rec.loopCount++;
        const payload = { soundKey, sourceId, loopCount: rec.loopCount };
        this.emit('loop', payload);
        handle.emit('loop', payload);
      } else {
        const payload = { soundKey, sourceId };
        this.emit('ended', payload);
        handle.emit('ended', payload);
        this.sourceManager.removeSource(sourceId);
      }
    };

    if (options.loop) {
      rec.loopCheckInterval = setInterval(() => {
        if (!this.sourceManager.activeSources.has(sourceId)) {
          clearInterval(rec.loopCheckInterval);
          return;
        }
        const elapsed = this.audioContext.currentTime - rec.scheduledStartTime;
        const count = Math.floor(elapsed / buffer.duration);
        if (count > rec.loopCount) {
          rec.loopCount = count;
          const payload = { soundKey, sourceId, loopCount: rec.loopCount };
          this.emit('loop', payload);
          handle.emit('loop', payload);
        }
      }, 100);
    }

    try {
      const { offset = 0, duration } = options;
      const startAt = rec.scheduledStartTime;
      if (duration !== undefined) {
        rec.source.start(startAt, offset, duration);
      } else if (offset > 0) {
        rec.source.start(startAt, offset);
      } else {
        rec.source.start(startAt);
      }

      const payload = {
        soundKey,
        sourceId,
        volume: options.volume || 1,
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
      if (rec.loopCheckInterval) clearInterval(rec.loopCheckInterval);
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

  async preload(key, localUrl, nightclub = false) {
    try {
      this.emit('loadstart', { soundKey: key, URL: localUrl, nightclub });
      const info = await this.loader.preload(key, localUrl);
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
    this.volumeManager.setVolume(this.audioContext, vol, soundKey, sourceId);
    return this;
  }

  setMasterVolume(vol) {
    const clamped = Math.max(0, Math.min(1, vol));
    this.masterGainNode.gain.setValueAtTime(clamped, this.audioContext.currentTime);
    return this;
  }

  fadeIn(durationMs = 1000, targetVolume = 1, soundKey = null, sourceId = null) {
    this.volumeManager.fadeIn(this.audioContext, durationMs, targetVolume, soundKey, sourceId);
    return this;
  }

  fadeOut(durationMs = 1000, stopAfter = true, soundKey = null, sourceId = null) {
    this.volumeManager.fadeOut(this.audioContext, durationMs, stopAfter, soundKey, sourceId);
    return this;
  }

  getActiveSources(key = null) {
    return this.sourceManager.getActiveSources(key);
  }

  getDuration(key) {
    return this.loader.getDuration(key);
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
    this.wasNightClubActive = false;
    this.previousNightClubIntensity = 0;
    this.setNextTrackEvent = this.setNextTrack.bind(this);
    this.setupEventListeners();
  }

  setupEventListeners() {
    eventBus.on(Events.NIGHTCLUB_TOGGLE, this.toggleNightClub.bind(this));

    eventBus.on(Events.VISIBILITY, async (visible) => {
      if (visible) {
        await this.resumeAllSounds();
      } else {
        await this.pauseAllSounds();
      }
    });

    eventBus.on(Events.SOUND_TOGGLE, async (enabled) => {
      if (enabled) {
        if (!this.mainMusic) {
          if (this.pausedMainMusic) {
            const offset =
              this.pausedMainMusic.playbackPosition % (this.pausedMainMusic.soundDuration || 1);
            this.mainMusic = await this.sound.play(this.pausedMainMusic.soundKey, {
              volume: this.pausedMainMusic.volume,
              loop: true,
              offset,
            });
            this.pausedMainMusic = null;
          } else {
            this.resumeAllSounds();
          }
        }
        if (this.resolvePause != null) this.resolvePause();
        this.resolvePause = null;
        this.pausePromise = null;
      } else {
        this.pausePromise = new Promise((resolve) => {
          this.resolvePause = resolve;
        });
        if (this.mainMusic) {
          const now = this.sound.audioContext.currentTime;
          const origOffset = this.mainMusic.offset || 0;
          const played = Math.max(0, now - this.mainMusic.scheduledStartTime);
          const duration = this.sound.getDuration(this.mainMusic.soundKey);
          this.pausedMainMusic = {
            soundKey: this.mainMusic.soundKey,
            volume: this.mainMusic.gainNode.gain.value,
            loop: true,
            scheduledStartTime: this.mainMusic.scheduledStartTime,
            playbackPosition: Math.max(0, origOffset + played),
            soundDuration: duration,
            originalOffset: origOffset,
            wasPlaying: true,
            isNightclubEnabled: true,
          };
          this.mainMusic.stop();
          this.mainMusic = null;
        }
      }
    });
  }

  async pauseAllSounds() {
    this.pausedSounds.clear();
    const active = this.sound.getActiveSources();
    const now = this.sound.audioContext.currentTime;
    for (const rec of active) {
      const origOffset = rec.offset || 0;
      const played = Math.max(0, now - rec.scheduledStartTime);
      const duration = this.sound.getDuration(rec.soundKey);
      this.pausedSounds.set(rec.sourceId, {
        soundKey: rec.soundKey,
        volume: rec.gainNode.gain.value,
        loop: rec.source.loop,
        startTime: rec.startTime,
        scheduledStartTime: rec.scheduledStartTime,
        originalOptions: rec.options,
        playbackPosition: Math.max(0, origOffset + played),
        soundDuration: duration,
        originalOffset: origOffset,
        wasPlaying: true,
        isNightclubEnabled: rec.isNightclubEnabled,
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
          const offset = rec.playbackPosition % (rec.soundDuration || 1);
          this.mainMusic = await this.sound.play(rec.soundKey, {
            ...opts,
            volume: rec.volume,
            loop: true,
            offset,
          });
        } else if (rec.playbackPosition < rec.soundDuration) {
          this.sound.play(rec.soundKey, {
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
      delay: 0.4,
    });
    if (!handle) return;
    this.sound.fadeIn(2000, 0.3, null, handle.sourceId);
    eventBus.emit(Events.SOUND_TOGGLE, true);
    handle.on('loop', this.setNextTrackEvent);
    eventBus.emit(Events.NOTIFICATION, {
      type: NOTIFICATION_TYPE.MUSIC,
      text: track.text,
    });
    this.mainMusic = handle;
  }

  async setNextTrack(event, force = false, customTrack = null) {
    if (force === true || (this.mainMusic && event?.sourceId === this.mainMusic.sourceId)) {
      if (this.pausePromise != null) {
        await this.pausePromise;
      }
      if (this.mainMusic) {
        this.mainMusic.off('loop', this.setNextTrackEvent);
        this.mainMusic.stop();
      }
      const next = customTrack == null ? playlist.nextTrack() : customTrack;
      await this.sound.preload(next.name, next.url, true);
      this.mainMusic = await this.sound.play(next.name, {
        loop: true,
        volume: 0,
        delay: 0.4,
      });
      if (this.mainMusic) {
        this.sound.fadeIn(2000, 0.3, null, this.mainMusic.sourceId);
        this.mainMusic.on('loop', this.setNextTrackEvent);
      }
      eventBus.emit(Events.NOTIFICATION, {
        type: NOTIFICATION_TYPE.MUSIC,
        text: next.text,
      });
    }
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
    await Promise.all([
      this.sound.preload(track.name, track.url, true),
      this.sound.preload('notification', SFX_SOUNDS.notification, false),
      this.sound.preload('hi', SFX_SOUNDS.hi, false),
      this.sound.preload('jump', SFX_SOUNDS.jump, false),
      this.sound.preload('hover', SFX_SOUNDS.hover, false),
      this.sound.preload('text', SFX_SOUNDS.text, false),
    ]);

    eventBus.on(Events.WAVING, () => {
      this.sound.play('hi', { loop: false, volume: 0.15 }).catch(() => {});
    });
    eventBus.on(Events.JUMP, () => {
      this.sound.play('jump', { loop: false, volume: 0.15 }).catch(() => {});
    });
    eventBus.on(Events.HOVER, () => {
      this.sound.play('hover', { loop: false, volume: 1.4 }).catch(() => {});
    });
    eventBus.on(Events.TEXT, () => {
      this.sound.play('text', { loop: false, volume: 0.8 }).catch(() => {});
    });
  }
}

export const audioManager = new AudioManager();
