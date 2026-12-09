<template>
  <div id="globalvue">
    <div class="fps">
      <span class="fps-text" :class="{ mobile: isMobile }">
        Connected: {{ currentConnected }}, Engine: {{ currentEngine }}, Frame: {{ currentFrame }} ms, {{ currentFPS }} FPS
      </span>
    </div>
    <div
      id="soundtoggle"
      :class="{ 'sound-off': !isSoundOn, mobile: isMobile }"
      @mouseenter="onMouseEnter"
      @click="onClick"
    >
      <div class="sound-bars">
        <div class="bar bar-1" :class="{ animate: isSoundOn }"></div>
        <div class="bar bar-2" :class="{ animate: isSoundOn }"></div>
        <div class="bar bar-3" :class="{ animate: isSoundOn }"></div>
        <div class="bar bar-4" :class="{ animate: isSoundOn }"></div>
      </div>
    </div>
  </div>
</template>

<script>
import { IS_MOBILE, audioAutoplayStatus, perfStats } from '../config/env.js';
import { eventBus, Events } from '../config/events.js';
import { mediator } from '../engine/Mediator.js';
import { audioManager } from '../audio/AudioEngine.js';

export default {
  name: 'GlobalHud',
  data() {
    return {
      isMobile: IS_MOBILE,
      isSoundOn: !audioAutoplayStatus.requiresUserGesture,
      fps: perfStats.FPS,
      engine: perfStats.ENGINE,
      frame: perfStats.RENDER,
      connected: perfStats.CONNECTED,
    };
  },
  computed: {
    currentFPS() {
      return this.fps;
    },
    currentEngine() {
      return this.engine;
    },
    currentFrame() {
      return this.frame;
    },
    currentConnected() {
      return this.connected;
    },
  },
  mounted() {
    this._onSoundToggle = (enabled) => {
      this.isSoundOn = Boolean(enabled);
    };
    this._onPostUpdate = () => {
      this.fps = perfStats.FPS;
      this.engine = perfStats.ENGINE;
      this.frame = perfStats.RENDER;
      this.connected = perfStats.CONNECTED;
    };
    eventBus.on(Events.SOUND_TOGGLE, this._onSoundToggle);
    eventBus.on(Events.POST_UPDATE, this._onPostUpdate);
  },
  unmounted() {
    eventBus.off(Events.SOUND_TOGGLE, this._onSoundToggle);
    eventBus.off(Events.POST_UPDATE, this._onPostUpdate);
  },
  methods: {
    onMouseEnter() {
      eventBus.emit(Events.HOVER);
    },
    onClick() {
      mediator.toggleFirstClick();
      if (audioManager.sound && audioManager.sound.audioContext) {
        audioManager.sound.audioContext.resume();
      }
      this.isSoundOn = !this.isSoundOn;
      eventBus.emit(Events.SOUND_TOGGLE, this.isSoundOn);
    },
  },
};
</script>

<style scoped>
.fps-text {
  position: fixed;
  top: 15px;
  right: 15px;
  font-size: 10px;
  color: #f03;
  padding: 5px;
  border-radius: 4px;
  z-index: 1001;
  width: 370px;
  font-family: monospace;
}

.mobile.fps-text {
  top: 3px;
  right: 3px;
  font-size: 6px;
  padding: 3px;
  width: 188px;
}

#soundtoggle {
  position: fixed;
  bottom: 25px;
  border-radius: 8px;
  right: 30px;
  z-index: 1000;
  width: 50px;
  height: 35px;
  background-color: #f03;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.3s ease;
}

#soundtoggle.sound-off {
  background-color: #ff003380;
}

@media (hover: hover) and (pointer: fine) {
  #soundtoggle.sound-off:hover {
    background-color: #f03;
  }
}

.mobile#soundtoggle {
  bottom: 20px;
  right: 20px;
  height: 30px;
}

.sound-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 18px;
}

.sound-bars .bar {
  width: 3px;
  background-color: #000;
  border-radius: 1px;
  transition: height 0.1s ease;
}

.sound-bars .bar.bar-1 {
  height: 6px;
}

.sound-bars .bar.bar-1.animate {
  animation: glitchWave1 0.8s infinite linear;
}

.sound-bars .bar.bar-2 {
  height: 12px;
}

.sound-bars .bar.bar-2.animate {
  animation: glitchWave2 1.2s infinite linear 0.1s;
}

.sound-bars .bar.bar-3 {
  height: 9px;
}

.sound-bars .bar.bar-3.animate {
  animation: glitchWave3 1.4s infinite linear 0.2s;
}

.sound-bars .bar.bar-4 {
  height: 15px;
}

.sound-bars .bar.bar-4.animate {
  animation: glitchWave4 1s infinite linear 0.3s;
}

.sound-off .sound-bars .bar.bar-1,
.sound-off .sound-bars .bar.bar-2,
.sound-off .sound-bars .bar.bar-3,
.sound-off .sound-bars .bar.bar-4 {
  height: 4px;
}

@keyframes glitchWave1 {
  0% { height: 6px; }
  12% { height: 18px; }
  25% { height: 3px; }
  37% { height: 16px; }
  50% { height: 2px; }
  62% { height: 14px; }
  75% { height: 8px; }
  87% { height: 1px; }
  100% { height: 6px; }
}

@keyframes glitchWave2 {
  0% { height: 12px; }
  15% { height: 2px; }
  30% { height: 17px; }
  45% { height: 5px; }
  60% { height: 19px; }
  75% { height: 1px; }
  90% { height: 11px; }
  100% { height: 12px; }
}

@keyframes glitchWave3 {
  0% { height: 9px; }
  20% { height: 16px; }
  40% { height: 3px; }
  60% { height: 18px; }
  80% { height: 1px; }
  100% { height: 9px; }
}

@keyframes glitchWave4 {
  0% { height: 15px; }
  10% { height: 4px; }
  20% { height: 19px; }
  30% { height: 1px; }
  40% { height: 13px; }
  50% { height: 20px; }
  60% { height: 2px; }
  70% { height: 17px; }
  80% { height: 6px; }
  90% { height: 1px; }
  100% { height: 15px; }
}
</style>
