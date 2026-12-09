<template>
  <div class="infos">
    <div ref="background" class="infos-background"></div>
    <div
      ref="close"
      class="bold close-infos"
      @mouseover="onMouseOver"
      @click="onClickClose"
    >
      [close]
    </div>
    <div class="infos-center">
      <div class="infos-title">
        <h1 class="anime">{{ item.title }}</h1>
        <h2 class="anime">{{ item.tags }}</h2>
      </div>
      <p class="anime">{{ item.infos?.text }}</p>
      <GlitchButton
        v-if="item.url"
        ref="button"
        class="infobutton --selected --force"
        :yolo="{ name: 'Visit' }"
        @button-click="onButtonClick"
      />
    </div>
  </div>
</template>

<script>
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { TextGlitch2D } from '../ui/TextGlitch2D.js';
import { animateLinesIn } from '../ui/SplitTextAnimator.js';
import GlitchButton from './GlitchButton.vue';

export default {
  name: 'WorkInfosModal',
  components: {
    GlitchButton,
  },
  props: {
    item: {
      type: Object,
      default: () => ({}),
    },
  },
  async beforeUpdate() {
    if (this.animateDestroy) {
      this.animateDestroy._force();
    }
    if (this.buttonEl) {
      gsap.killTweensOf(this.buttonEl);
      this.buttonEl.style.opacity = '0.0001';
    }
  },
  async updated() {
    const targets = this.$el.querySelectorAll('.anime');
    if (this.animateDestroy) {
      this.animateDestroy();
    }
    this.animateDestroy = await animateLinesIn(targets, 1);
    this.buttonEl = this.$el.querySelector('.infobutton');
    if (this.buttonEl) {
      gsap.set(this.buttonEl, { opacity: 0 });
      gsap.to(this.buttonEl, {
        opacity: 1,
        duration: 0.75,
        delay: 1,
        ease: 'power2.out',
      });
    }
  },
  async mounted() {
    this.onKeyDown = (e) => {
      if (e.key === 'Escape') {
        this.$router.push(`/works${window.location.search}`);
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('click', this.onInfoClick);

    this.$nextTick(async () => {
      const targets = this.$el.querySelectorAll('.anime');
      this.animateDestroy = await animateLinesIn(targets, 1);
      if (this.$refs.background) {
        this.$refs.background.style.opacity = '0.75';
      }
      this.buttonEl = this.$el.querySelector('.infobutton');
      if (this.buttonEl) {
        this.buttonEl.style.opacity = '0';
        gsap.to(this.buttonEl, {
          opacity: 1,
          duration: 0.75,
          delay: 1,
          ease: 'power2.out',
        });
      }
    });

    if (this.$refs.close) {
      this.textGlitch = new TextGlitch2D(this.$refs.close, {
        speed: 0.01,
        characterType: 'normal',
        glitchAmount: 0.2,
        glitchDuration: 0.5,
      });
      this.textGlitch.start(0.5);
    }
  },
  unmounted() {
    if (this.animateDestroy) {
      this.animateDestroy();
      this.animateDestroy = null;
    }
    if (this.textGlitch) {
      this.textGlitch.destroy();
      this.textGlitch = null;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('click', this.onInfoClick);
  },
  methods: {
    onInfoClick(e) {
      e.stopPropagation();
      if (e.target === this.$refs.background) {
        this.onClickClose();
      }
    },
    onClickClose() {
      this.$router.push(`/works${window.location.search}`);
    },
    onButtonClick() {
      if (this.item.url) {
        window.open(this.item.url, '_blank', 'noopener,noreferrer');
      }
    },
    onMouseOver() {
      if (this.textGlitch) {
        this.textGlitch.start(0.5);
      }
      eventBus.emit(Events.HOVER);
    },
  },
};
</script>

<style scoped>
.close-infos {
  position: absolute;
  top: 50px;
  left: 50%;
  right: 50%;
  z-index: 1000;
  width: 100px;
  height: 30px;
  transform: translate(-50%);
  text-align: center;
  font-size: max(1.3888888889vw, 20px);
  line-height: max(1.3888888889vw, 20px);
}

.close-infos:hover {
  cursor: pointer;
}

.mobile .close-infos {
  font-size: 16px;
  top: 20px;
}

.infos {
  pointer-events: initial;
  z-index: 0;
  color: #f03;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
}

.infos-background {
  position: absolute;
  top: 0;
  left: 0;
  background: #000;
  opacity: 0;
  transition: opacity 1s ease-in-out;
  width: 100%;
  height: 100%;
}

h1 {
  text-align: left;
  font-size: max(6.25vw, 90px);
  line-height: max(6.25vw, 90px);
  margin-bottom: 20px;
}

h2 {
  padding-bottom: 20px;
  display: block;
  margin: auto;
  text-align: left;
}

p {
  text-align: justify;
  word-wrap: break-word;
  font-weight: 500;
  font-size: max(1.3888888889vw, 20px);
  line-height: max(1.5972222222vw, 23px);
}

.infos-center {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 700px;
  max-width: 80%;
}

.infobutton {
  display: block;
  margin-top: 50px;
}

.mobile .infos-title {
  font-size: 14px;
}

@media (max-width: 780px) {
  h1 {
    font-size: 45px;
    line-height: 45px;
    margin-bottom: 15px;
    text-align: center;
    margin-top: 60px;
  }

  h2 {
    text-align: center;
    padding-bottom: 15px;
  }

  p {
    font-size: 16px;
    line-height: 20px;
    text-align: center;
  }

  .infobutton {
    margin: 30px auto auto;
  }
}
</style>
