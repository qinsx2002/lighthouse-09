<template>
  <div id="leftencart">
    <div class="title-container">
      <h1 id="smsy" class="bold anime">
        <span class="transi"> SMSY <span class="tm">©</span> 26’ </span>
      </h1>
      <br />
      <h2 class="anime">クリエイティブテクノロジスト</h2>
      <h3 class="medium anime">
        Creative Development <br />
        &amp; Experience Designer
      </h3>
      <h4 class="medium anime"> Raised on '90s classics </h4>
      <LeftTutorial v-if="isHome" />
    </div>
  </div>
</template>

<script>
import { animateLinesIn } from '../ui/SplitTextAnimator.js';
import LeftTutorial from './LeftTutorial.vue';

export default {
  name: 'TopLeftEncart',
  components: {
    LeftTutorial,
  },
  computed: {
    isHome() {
      return this.$route.name === 'home';
    },
  },
  async mounted() {
    const targets = this.$el.querySelectorAll('.anime');
    this.animateDestroy = await animateLinesIn(targets);
  },
  unmounted() {
    if (this.animateDestroy) {
      this.animateDestroy();
      this.animateDestroy = null;
    }
  },
};
</script>

<style scoped>
#smsy {
  font-size: max(2.6388888889vw, 38px);
  line-height: max(2.6388888889vw, 38px);
}

#smsy .tm {
  display: inline-block;
  font-size: max(0.9631944444vw, 13.87px);
  line-height: max(0.9631944444vw, 13.87px);
  vertical-align: top;
}

h1 {
  font-size: max(2.6388888889vw, 38px);
  line-height: max(2.6388888889vw, 38px);
  font-weight: 400;
  letter-spacing: 1.12px;
  word-wrap: break-word;
}

h2 {
  font-size: max(0.625vw, 9px);
  line-height: max(0.625vw, 9px);
  font-weight: 400;
  color: #f03;
}

h3 {
  font-size: max(0.6944444444vw, 10px);
  line-height: max(0.6944444444vw, 10px);
  margin-top: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.11px;
  word-wrap: break-word;
}

h4 {
  font-size: max(0.625vw, 9px);
  line-height: max(0.625vw, 9px);
  font-weight: 400;
  margin-top: 5px;
  letter-spacing: 0.11px;
  word-wrap: break-word;
}
</style>
