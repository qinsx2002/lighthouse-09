<template>
  <div id="about" :class="{ mobile: isMobile, landscape: isLandscape }">
    <div id="about-background"></div>
    <div class="title-container">
      <h1 id="smsy" class="bold">SMSY <span>©</span> 26’</h1>
      <h2> クリエイティブテクノロジスト</h2>
      <div class="big-title">SMSY</div>
      <h3> クリエイティブテクノロジスト</h3>
    </div>
    <div id="about-text-container">
      <div class="about-text-container-half">
        <p>
          My projects are influenced by everyone I meet, from Gobelins school to university
          classmates, Google Creative Lab, artist friends and makers. They've all helped me
          develop my signature technique throughout the years.
        </p>
        <p>
          I started working in digital 12 years ago from Paris - 93. Since then, I've earned 50+
          international awards including Gold Cannes Lion, Awwwards, Adobe Cutting Edge, and FWA (
          days, months, and year award ) both as an independent creative technologist and as part
          of teams.
        </p>
        <p>
          I help people understand technical and graphical challenges shaping digital experiences,
          creating 3D interactive graphics, computational code, marketing experiences, &amp; visual
          arts. Contact me for availabilities.
        </p>
      </div>
      <div class="about-text-container-half">
        <p>
          私はデジタル体験を形作るための技術的およびグラフィックの課題を人々に理解していただくための手助けや、3Dインタラクティブグラフィックス、計算コード、ビジュアルアート等の制作の支援をしています。
        </p>
        <p>私は現在フリーランスでのプロジェクト対応が可能です。</p>
      </div>
      <div class="links">
        <a href="mailto:samuel.honigstein@gmail.com" @mouseenter="linkEnter">[CONTACT]</a>
        <a href="https://x.com/Samsyyyy" target="_blank" rel="noopener noreferrer" @mouseenter="linkEnter">[X]</a>
        <a
          href="https://www.linkedin.com/in/samuel-honigstein-12412851/"
          target="_blank"
          rel="noopener noreferrer"
          @mouseenter="linkEnter"
        >[LINKEDIN]</a>
      </div>
    </div>
    <div class="credits">
      <h2 class="bold"> Credits :</h2>
      <a href="https://duss.booth.pm/items/6110446" target="_blank" rel="noopener noreferrer">[Avatar model modified]</a>
      <a href="https://x.com/acolad16" target="_blank" rel="noopener noreferrer">[Interfaces help from Acolad]</a>
      <a href="https://x.com/JulienSuard" target="_blank" rel="noopener noreferrer">[Forever building cybercity with Julien]</a>
    </div>
  </div>
</template>

<script>
import { IS_MOBILE } from '../config/env.js';
import { eventBus, Events } from '../config/events.js';
import { audioManager } from '../audio/AudioEngine.js';
import { animateLinesIn } from '../ui/SplitTextAnimator.js';

export default {
  name: 'AboutView',
  data() {
    return {
      isMobile: IS_MOBILE,
    };
  },
  computed: {
    isLandscape() {
      return this.$store.state.isLandscape && IS_MOBILE;
    },
  },
  async mounted() {
    audioManager.setNightClub(1, 500);
    const targets = this.$el.querySelectorAll('.big-title, h1, h2, h3, p, a');
    this.$nextTick(() => {
      const bg = this.$el.querySelector('#about-background');
      if (bg) bg.style.opacity = '1';
    });
    this.animateDestroy = await animateLinesIn(targets);
  },
  unmounted() {
    if (this.animateDestroy) {
      this.animateDestroy();
      this.animateDestroy = null;
    }
    audioManager.setNightClub(0, 5000);
  },
  methods: {
    linkEnter() {
      eventBus.emit(Events.HOVER);
    },
  },
};
</script>

<style scoped>
#about {
  font-family: forma-djr-display, sans-serif !important;
}

a {
  cursor: pointer !important;
  text-decoration: none;
  color: #f03;
  display: block;
  font-weight: 500;
}

a:hover {
  text-decoration: underline;
}

#about-background {
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: opacity 3s;
  position: fixed;
  top: 0;
  left: 0;
  background-color: #000000bf;
}

#about-text-container {
  pointer-events: none;
  margin-left: 50px;
  margin-bottom: 50px;
  width: 80%;
  max-width: 1400px;
  display: block;
  z-index: 100;
  position: absolute;
  bottom: 0;
}

#about-text-container p {
  margin-bottom: 50px;
}

#about-text-container .about-text-container-half:nth-child(2) {
  vertical-align: top;
  margin-left: 20px;
}

.about-text-container-half {
  width: 40%;
  min-width: 400px;
  display: inline-block;
}

h1 {
  font-size: 28px;
  font-weight: 400;
  letter-spacing: 1.12px;
}

h2 {
  margin-top: 6px;
  font-size: 9px;
  font-weight: 400;
  line-height: 11px;
  color: #f03;
}

h3 {
  color: #f03;
  font-size: 12px;
  font-weight: 400;
  margin-top: 5px;
  text-align: right;
}

#smsy span {
  font-size: 13.87px;
  vertical-align: top;
}

.big-title {
  color: #f03;
  font-size: 139px;
  font-weight: 500;
  line-height: 139px;
  letter-spacing: 5.56px;
}

p {
  width: 100%;
  font-size: max(1.25vw, 18px);
  line-height: max(1.4583333333vw, 21px);
  font-weight: 500;
  color: #f03;
}

.links {
  margin-top: 20px;
  width: 300px;
  text-align: left;
  vertical-align: bottom;
}

.links a {
  pointer-events: auto;
  cursor: pointer !important;
  display: inline-block;
  color: #f03;
  margin-right: 10px;
  font-size: 24px;
  font-weight: 400;
  word-wrap: break-word;
  text-decoration: inherit;
}

.links a:hover {
  cursor: pointer !important;
  text-decoration: underline;
}

.credits {
  position: absolute;
  bottom: 50px;
  right: 100px;
  z-index: 100;
}

.credits h2 {
  font-size: 12px;
  font-weight: 400;
  line-height: 14px;
  color: #f03;
  margin-bottom: 5px;
}

.credits a {
  cursor: pointer !important;
  padding-bottom: 1px;
  padding-top: 1px;
}

@media (max-width: 1200px) {
  .landscape.mobile .credits {
    display: none;
  }

  .credits {
    display: none;
    transform: scale(0.6);
    transform-origin: bottom right;
    margin-right: 37px;
  }

  #about .about-text-container-half:nth-child(2) {
    display: none;
  }

  .mobile #about .credits {
    bottom: 20px;
    right: 20px;
  }

  .mobile #about .big-title,
  .mobile #about h3 {
    display: none;
  }

  .mobile #about p {
    font-size: 16px;
    width: 80%;
    margin-bottom: 30px;
  }

  .mobile #about #about-text-container > div:nth-child(1) > p:nth-child(3) {
    margin-bottom: 0;
  }

  .mobile #about #about-text-container {
    margin-left: 20px;
    width: 50%;
    max-width: 100%;
    margin-bottom: 20px;
  }

  .mobile #about .about-text-container-half:nth-child(2) {
    display: none;
  }

  .mobile.landscape a {
    font-size: 18px;
  }

  .mobile.landscape .title-container {
    top: 60px !important;
  }

  .mobile.landscape #about-text-container {
    font-size: 14px !important;
    width: 100% !important;
  }

  .mobile.landscape .about-text-container-half * {
    font-size: 10px !important;
    line-height: 10px !important;
  }

  .mobile.landscape .about-text-container-half {
    width: 50%;
    min-width: 50%;
  }
}
</style>
