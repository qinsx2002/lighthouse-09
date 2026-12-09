<template>
  <div ref="tuto0" class="left-tutorial">
    <div class="left-tutorial-container">
      <div class="triangle-container">
        <TriangleIcon class="top" />
      </div>
      <div class="triangle-container">
        <TriangleIcon class="left" />
        <TriangleIcon class="bottom" />
        <TriangleIcon class="right" />
      </div>
    </div>
    <div class="left-tutorial-container">
      <h1 class="bold"> CONTROL </h1>
    </div>
  </div>
  <div ref="tuto1" class="left-tutorial">
    <div class="left-tutorial-container">
      <div class="square-container">
        <h1 class="space bold"> SPACE </h1>
      </div>
    </div>
    <div class="left-tutorial-container">
      <h1 class="bold"> JUMP </h1>
    </div>
  </div>
</template>

<script>
import gsap from 'gsap';
import { AppState, appState } from '../config/states.js';
import TriangleIcon from './TriangleIcon.vue';

export default {
  name: 'LeftTutorial',
  components: {
    TriangleIcon,
  },
  mounted() {
    this.$nextTick(() => {
      const state = { opacity: 0 };
      const shouldDelay =
        appState.current === AppState.ABOUT || appState.current === AppState.IDLE;
      this.tween = gsap.to(state, {
        opacity: 1,
        duration: 1,
        delay: shouldDelay ? 1 : 0,
        onUpdate: () => {
          if (this.$refs.tuto0) {
            this.$refs.tuto0.style.opacity = String(Math.random() * state.opacity);
          }
          if (this.$refs.tuto1) {
            this.$refs.tuto1.style.opacity = String(Math.random() * state.opacity);
          }
        },
        onComplete: () => {
          if (this.$refs.tuto0) this.$refs.tuto0.style.opacity = '1';
          if (this.$refs.tuto1) this.$refs.tuto1.style.opacity = '1';
        },
      });
    });
  },
  unmounted() {
    if (this.tween) {
      this.tween.kill();
      this.tween = null;
    }
  },
};
</script>

<style scoped>
.mobile .left-tutorial {
  display: none;
}

.left-tutorial-container {
  display: inline-block;
  width: 50%;
}

.triangle-container {
  text-align: left;
}

.left-tutorial {
  opacity: 0;
  margin-top: 50px;
  display: block;
  width: 100%;
  pointer-events: none;
}

.square-container {
  background-color: #f03;
  width: 70px;
  border-radius: 5px;
  text-align: center;
}

.space {
  font-size: 10px;
  font-weight: 700;
  line-height: 10px;
  letter-spacing: 0.2px;
  word-wrap: break-word;
  color: #000;
  padding: 5px;
}

h1 {
  color: #f03;
  font-size: 11px;
  font-weight: 400;
  text-transform: uppercase;
  line-height: 11px;
  letter-spacing: 0.22px;
  word-wrap: break-word;
}
</style>
