export const QUALITY_TIERS = Object.freeze([
  Object.freeze({ name: 'high', dprScale: 1.0, reflectionScale: 0.75 }),
  Object.freeze({ name: 'medium', dprScale: 0.85, reflectionScale: 0.5 }),
  Object.freeze({ name: 'low', dprScale: 0.72, reflectionScale: 0.35 }),
  Object.freeze({ name: 'potato', dprScale: 0.6, reflectionScale: 0.25 }),
]);

const DOWNGRADE_FPS_THRESHOLD = 42;
const UPGRADE_FPS_THRESHOLD = 54;
const DOWNGRADE_HOLD_SEC = 1.5;
const UPGRADE_HOLD_SEC = 3.5;
const FPS_EMA_ALPHA = 0.1;

function resolveInitialTierIndex(opts = {}) {
  if (typeof opts.forcedQuality === 'string') {
    const idx = QUALITY_TIERS.findIndex((t) => t.name === opts.forcedQuality.toLowerCase());
    if (idx !== -1) return idx;
  }
  if (opts.lowPowerMode) return 3;
  if (opts.isMobile) return 1;
  return 0;
}

export class AdaptiveQualityController {
  constructor(options = {}) {
    this.enabled = options.enabled !== false && typeof options.forcedQuality !== 'string';
    this.minTierIndex = resolveInitialTierIndex(options);
    this.tierIndex = this.minTierIndex;
    this.maxTierIndex = QUALITY_TIERS.length - 1;
    this.smoothedFps = 60;
    this._lowFpsDuration = 0;
    this._highFpsDuration = 0;
    this._listeners = [];
  }

  get currentTier() {
    return QUALITY_TIERS[this.tierIndex];
  }

  onChange(fn) {
    this._listeners.push(fn);
    return () => {
      const idx = this._listeners.indexOf(fn);
      if (idx !== -1) this._listeners.splice(idx, 1);
    };
  }

  setLowPowerMode(isLowPower) {
    if (!isLowPower) return;
    this.minTierIndex = Math.max(this.minTierIndex, 3);
    if (this.tierIndex < this.minTierIndex) {
      this._applyTier(this.minTierIndex);
    }
  }

  update(dt, instantFps) {
    if (!this.enabled || dt <= 0 || !Number.isFinite(instantFps) || instantFps <= 0) {
      return false;
    }

    const clampedDt = Math.min(dt, 0.25);
    const clampedFps = Math.min(instantFps, 144);
    this.smoothedFps = this.smoothedFps * (1 - FPS_EMA_ALPHA) + clampedFps * FPS_EMA_ALPHA;

    if (this.smoothedFps < DOWNGRADE_FPS_THRESHOLD) {
      this._lowFpsDuration += clampedDt;
      this._highFpsDuration = 0;
      if (this._lowFpsDuration >= DOWNGRADE_HOLD_SEC && this.tierIndex < this.maxTierIndex) {
        this._lowFpsDuration = 0;
        this._applyTier(this.tierIndex + 1);
        return true;
      }
      return false;
    }

    if (this.smoothedFps > UPGRADE_FPS_THRESHOLD) {
      this._highFpsDuration += clampedDt;
      this._lowFpsDuration = 0;
      if (this._highFpsDuration >= UPGRADE_HOLD_SEC && this.tierIndex > this.minTierIndex) {
        this._highFpsDuration = 0;
        this._applyTier(this.tierIndex - 1);
        return true;
      }
      return false;
    }

    this._lowFpsDuration = Math.max(0, this._lowFpsDuration - clampedDt * 0.5);
    this._highFpsDuration = Math.max(0, this._highFpsDuration - clampedDt * 0.5);
    return false;
  }

  _applyTier(nextIndex) {
    this.tierIndex = nextIndex;
    const tier = QUALITY_TIERS[this.tierIndex];
    for (let i = 0; i < this._listeners.length; i++) {
      this._listeners[i](tier, this.tierIndex);
    }
  }
}
