<template>
  <div
    ref="surround"
    class="surround"
    :class="{ '--selected': isSelected }"
    @click="onClick"
    @mouseover="onMouseOver"
  >
    <p ref="textinbutton" class="bold">{{ yolo.name }}</p>
  </div>
</template>

<script>
import { IS_MOBILE } from '../config/env.js';
import { eventBus, Events } from '../config/events.js';
import { TextGlitch2D } from '../ui/TextGlitch2D.js';

export default {
  name: 'GlitchButton',
  props: {
    yolo: {
      type: Object,
      default: () => ({ name: '' }),
    },
    isSelected: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['buttonClick'],
  data() {
    return {
      isMobile: IS_MOBILE,
    };
  },
  mounted() {
    if (this.$refs.textinbutton) {
      this.textGlitch = new TextGlitch2D(this.$refs.textinbutton, {
        speed: 0.1,
        glitchAmount: 0.2,
        glitchDuration: 0.5,
      });
      this.textGlitch.start(0.5);
    }
  },
  unmounted() {
    if (this.textGlitch) {
      this.textGlitch.destroy();
      this.textGlitch = null;
    }
  },
  methods: {
    onClick() {
      this.$emit('buttonClick', this.yolo);
    },
    onMouseOver() {
      if (this.isMobile) return;
      const el = this.$refs.surround;
      if (!el) return;
      if (el.classList.contains('--selected') && !el.classList.contains('--force')) {
        return;
      }
      if (this.textGlitch) {
        this.textGlitch.start(0.5);
      }
      eventBus.emit(Events.HOVER);
    },
  },
};
</script>

<style scoped>
p {
  text-align: center;
  color: #f03;
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0.21px;
  word-wrap: break-word;
  display: block;
  height: 100%;
  line-height: 32px;
  pointer-events: none;
}

.surround {
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  pointer-events: auto;
  background-color: #0000;
  transition: background-color 0.3s ease-in-out, color 0.3s ease-in-out;
  cursor: pointer !important;
  justify-content: center;
  align-items: center;
  border-radius: 30px;
  width: 120px;
  height: 35px;
}

.surround p {
  transition: color 0.3s;
}

@media (hover: hover) and (pointer: fine) {
  .surround:hover {
    background-color: #ff0033bf;
  }

  .surround:hover p {
    color: #000;
  }
}

.surround.--selected {
  background-color: #f03;
}

.surround.--selected p {
  color: #000;
}

.mobile .surround {
  width: 100px !important;
}
</style>
