<template>
  <div id="tutorial">
    <GlitchButton
      id="skipbutton"
      ref="skipbutton"
      class="--selected --force"
      :class="{ mobile: isMobile }"
      :yolo="model"
      @button-click="onClickSkip"
    />
  </div>
</template>

<script>
import gsap from 'gsap';
import { IS_MOBILE } from '../config/env.js';
import { eventBus, Events } from '../config/events.js';
import GlitchButton from '../components/GlitchButton.vue';

export default {
  name: 'TutorialView',
  components: {
    GlitchButton,
  },
  data() {
    return {
      isMobile: IS_MOBILE,
      model: { name: 'SKIP' },
    };
  },
  mounted() {
    this._onSkipTimer = () => this.onClickSkip();
    eventBus.on(Events.SKIP_TIMER, this._onSkipTimer);
  },
  unmounted() {
    eventBus.off(Events.SKIP_TIMER, this._onSkipTimer);
  },
  methods: {
    onClickSkip() {
      this.$store.commit('setTutorialCompleted', true);
      this.$router.push(`/${window.location.search}`);
    },
    beforeLeave() {
      const target = this.$refs.skipbutton?.$el || this.$refs.skipbutton;
      if (target) {
        gsap.to(target, { duration: 0.5, opacity: 0 });
      }
    },
  },
};
</script>

<style scoped>
#tutorial {
  opacity: 1;
  position: fixed;
  bottom: 0;
  left: 50%;
  z-index: 100000;
}

#tutorial #skipbutton {
  margin-bottom: 20px;
  transform: translate(-50%);
}

.mobile#skipbutton {
  margin-bottom: 0;
}
</style>
