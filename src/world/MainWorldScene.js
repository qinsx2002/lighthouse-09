import { Group } from 'three/webgpu';
import { eventBus, Events } from '../config/events.js';
import { AppState, appState } from '../config/states.js';
import { runtimeFlags } from '../config/env.js';
import { getRemainingQuestCount } from '../data/quests.js';
import { multiplayer } from '../multiplayer/MultiplayerManager.js';
import { player } from '../player/Player.js';
import { interactionManager } from './InteractionManager.js';
import { CyberCity } from './CyberCity.js';
import { IntroText } from './IntroText.js';
import { WorksVideoScreen } from './WorksVideoScreen.js';
import { EmojiParticles } from './ParticleSystem.js';
import { SpeedLines } from './SpeedLines.js';
import { ReflectiveFloor } from './ReflectiveFloor.js';
import { NPCManager } from './NPCManager.js';
import { DJBooth } from './DJBooth.js';
import { ColorMachine } from './ColorMachine.js';
import { PartyDance } from './PartyDance.js';
import { ProximityGroove } from './ProximityGroove.js';

export class MainWorldScene extends Group {
  constructor() {
    super();
    eventBus.on(Events.QUEST_COMPLETED, () => {
      if (
        getRemainingQuestCount() === 0 &&
        runtimeFlags.secretUnlocked === false &&
        appState.current === AppState.IDLE
      ) {
        this.partyDance.active = true;
      }
    });
  }

  setState(nextState, opts) {
    const tasks = [];
    tasks.push(this.city.setState(nextState, opts));

    this.add(this.videoModule);
    this.add(this.screenLines);
    this.remove(this.workLines);
    this.remove(this.aboutLines);

    this.colorMachine.active = false;
    this.particles.active = true;
    this.aboutLines.active = false;
    this.screenLines.active = false;
    this.workLines.active = false;
    this.proximityChecker.active = false;
    this.partyDance.active = false;

    switch (nextState) {
      case AppState.VOID:
        this.reflector?.setReflectionEnabled(true);
        this.particles.active = false;
        tasks.push(this.videoModule.setState(nextState, opts));
        break;
      case AppState.IDLE:
        this.reflector?.setReflectionEnabled(true);
        this.colorMachine.active = true;
        this.screenLines.active = true;
        this.proximityChecker.active = true;
        this.partyDance.active = getRemainingQuestCount() === 0 && runtimeFlags.soundEnabled;
        tasks.push(this.videoModule.setState(nextState, opts));
        break;
      case AppState.WORKS:
        // WORKS 状态大屏占满视口，关闭地板实时反射 Pass 消除冗余双遍渲染
        this.reflector?.setReflectionEnabled(false);
        this.workLines.active = true;
        this.particles.active = false;
        tasks.push(this.videoModule.setState(nextState, opts));
        this.add(this.workLines);
        break;
      case AppState.ABOUT:
        this.reflector?.setReflectionEnabled(true);
        this.remove(this.screenLines);
        this.add(this.aboutLines);
        this.aboutLines.reset();
        this.aboutLines.active = true;
        tasks.push(this.videoModule.setState(nextState, opts));
        break;
      case AppState.INFO:
        this.reflector?.setReflectionEnabled(false);
        tasks.push(this.videoModule.setState(nextState, opts));
        break;
    }

    return Promise.all(tasks);
  }

  async preload() {
    this.city = new CyberCity();
    this.add(this.city);

    this.introText = new IntroText();
    this.add(this.introText);

    this.videoModule = new WorksVideoScreen();

    await Promise.all([
      EmojiParticles.preload(),
      this.city.preload(),
      this.introText.preload(),
      this.videoModule.preload(),
      player.preload(),
      interactionManager.preload(),
    ]);

    this.npcs = new NPCManager();
    this.djBooth = new DJBooth();
    this.colorMachine = new ColorMachine();
    this.partyDance = new PartyDance();
    this.proximityChecker = new ProximityGroove();

    await Promise.all([
      this.npcs.init(),
      this.djBooth.init(),
      this.colorMachine.init(),
      this.partyDance.init(),
      this.proximityChecker.init(),
    ]);

    multiplayer.setDancers(this.npcs.dancers);
    this.add(this.djBooth);
    this.djBooth.active = true;
    this.add(this.colorMachine);
    this.colorMachine.active = false;
    this.add(this.partyDance);
    this.partyDance.active = false;
    this.add(this.proximityChecker);
    this.proximityChecker.active = false;
  }

  async init() {
    this.buildParticles();
    this.reflector = new ReflectiveFloor();
    this.add(this.reflector);
    this.npcs.setupNpcs();
  }

  buildParticles() {
    this.particles = new EmojiParticles(player.capsule, () => {
      if (player?.controls?.actualVelocity != null) {
        return player.controls.actualVelocity.length() > 0.1;
      }
      return false;
    });
    this.add(this.particles);

    this.screenLines = new SpeedLines({
      useBorderScale: 0,
      definition: 6,
      lineLength: 4,
      lifeSpan: 0.4,
      directionSpeed: 180,
      autoSpawnRate: 150,
      autoSpawn: false,
      lineWidth: 0.1,
      particlesModifierConfig: {
        offset: { x: 0, y: 0, z: -80 },
        random: { x: 0, y: 0, z: 0 },
        randomOffset: { x: 20, y: 20, z: 10 },
        minRandomOffset: { x: 60, y: 60, z: 0 },
        useWorld: false,
      },
      spawnCondition: () => {
        if (runtimeFlags.secretUnlocked === true || runtimeFlags.isInSpecialZone === true) {
          return true;
        }
        if (player?.controls?.actualVelocity != null) {
          return player.controls.actualVelocity.length() > 0.1;
        }
        return false;
      },
    });

    this.aboutLines = new SpeedLines({
      definition: 12,
      lifeSpan: 4,
      lineLength: 10,
      useBorderScale: 1,
      autoSpawnRate: 100,
      autoSpawn: false,
      directionSpeed: 20,
      useOscillation: false,
      lineWidth: 0,
      particlesColors: [0xbaffff, 0xe8c5c1, 0x3180ff],
      particlesModifierConfig: {
        offset: { x: -10, y: 1, z: -50 },
        random: { x: 0, y: 0, z: 0 },
        randomOffset: { x: 1, y: 30, z: 1 },
        minRandomOffset: { x: 0, y: 0, z: 0 },
        useWorld: false,
      },
    });

    const worksAnchor = new Group();
    worksAnchor.rotation.y = Math.PI * 0.5;
    worksAnchor.position.copy(this.videoModule.position);

    this.workLines = new SpeedLines({
      source: worksAnchor,
      useBorderScale: 0,
      definition: 6,
      lineLength: 1,
      lifeSpan: 1.5,
      directionSpeed: 100,
      autoSpawnRate: 100,
      autoSpawn: false,
      lineWidth: 0.05,
      particlesModifierConfig: {
        offset: { x: 0, y: 0, z: -15 },
        random: { x: 0, y: 0, z: 0 },
        randomOffset: { x: 20, y: 20, z: 10 },
        minRandomOffset: { x: 25, y: 25, z: 0 },
        useWorld: false,
      },
      spawnCondition: () => appState.current === AppState.WORKS,
    });
    this.workLines.autoSpawn = true;
  }

  setCurrentWork(work) {
    return this.videoModule.setCurrentWork(work);
  }
}
