<template>
  <div v-if="isVisible" id="topmenu">
    <GlitchButton
      v-for="item in itemsWithSelection"
      :key="item.path"
      :yolo="item"
      :is-selected="item.isSelected"
      @button-click="onButtonClick"
    />
  </div>
</template>

<script>
import { AppState } from '../config/states.js';
import GlitchButton from './GlitchButton.vue';

export default {
  name: 'TopMenuView',
  components: {
    GlitchButton,
  },
  data() {
    return {
      items: [
        { name: 'EXPLORE', path: '/' },
        { name: 'WORKS', path: '/works' },
        { name: 'ABOUT', path: '/about' },
      ],
    };
  },
  computed: {
    isVisible() {
      return this.$store.state.currentState !== AppState.INFO;
    },
    isHome() {
      return this.$store.state.currentState === AppState.IDLE || this.$route.path === '/';
    },
    isAbout() {
      return this.$store.state.currentState === AppState.ABOUT || this.$route.path === '/about';
    },
    isWorks() {
      return this.$store.state.currentState === AppState.WORKS || this.$route.path === '/works';
    },
    itemsWithSelection() {
      return this.items.map((item) => ({
        ...item,
        isSelected: this.getIsSelected(item),
      }));
    },
  },
  methods: {
    onButtonClick(item) {
      this.$router.push(`${item.path}${window.location.search}`);
    },
    getIsSelected(item) {
      switch (item.path) {
        case '/':
          return this.isHome;
        case '/about':
          return this.isAbout;
        case '/works':
          return this.isWorks;
        default:
          return false;
      }
    },
  },
};
</script>

<style scoped>
#topmenu {
  position: fixed;
  top: 0;
  left: 50%;
  translate: -50% 0;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
  margin-top: 50px;
}

.mobile #topmenu {
  margin-top: 20px;
  left: 20px;
  translate: 0 0;
}

.mobile #topmenu .surround {
  width: 25%;
}

.surround:nth-child(2) {
  margin-left: 20px;
  margin-right: 20px;
}

.mobile.portrait .surround:nth-child(2) {
  margin-left: 10px;
  margin-right: 10px;
}
</style>
