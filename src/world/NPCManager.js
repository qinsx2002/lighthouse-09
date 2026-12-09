import { Color } from 'three/webgpu';
import gsap from 'gsap';
import { eventBus, Events } from '../config/events.js';
import { HOME_POSITION, NOTIFICATION_TYPE, WORKS_FOCUS_POSITION } from '../config/constants.js';
import {
  IS_DEBUG,
  IS_MOBILE,
  resolveAudioUnlocked,
  setSecretUnlocked,
} from '../config/env.js';
import { completeQuest, getCompletedQuests, QuestId } from '../data/quests.js';
import { SECRET_TRACK } from '../data/tracks.js';
import { avatarFactory } from '../avatar/AvatarFactory.js';
import { player } from '../player/Player.js';
import { audioManager } from '../audio/AudioEngine.js';
import { dialogManager } from './DialogManager.js';
import { interactionManager } from './InteractionManager.js';

const DJ_CROWD_ORIGIN = {
  x: 0.15826390715561,
  y: -0.000009999999994791953,
  z: -85.1421202461146,
};
const DJ_CROWD_FACING = -Math.PI * 0.5;
const DANCER_SCALE = 2;
const DANCER_BASE_COLOR = new Color(0x242424);
const COMPLETED_BLUE = new Color(0x1e90ff);
const COMPLETED_EMISSIVE = new Color(0x00bfff);

function generateCrowdFormation(count, origin, lateralSpacing, depthSpacing, direction = 'X-') {
  const list = [];
  let spawned = 1;
  let row = 1;

  while (spawned < count) {
    const rowCount = Math.min(row * 2, count - spawned);
    for (let i = 0; i < rowCount && spawned < count; i++) {
      const spread = rowCount === 1 ? 0 : i * lateralSpacing - ((rowCount - 1) * lateralSpacing) / 2;
      let pos;
      if (direction === 'X+') {
        pos = { x: origin.x + row * depthSpacing, y: origin.y, z: origin.z + spread };
      } else if (direction === 'X-') {
        pos = { x: origin.x - row * depthSpacing, y: origin.y, z: origin.z + spread };
      } else if (direction === 'Z-') {
        pos = { x: origin.x + spread, y: origin.y, z: origin.z - row * depthSpacing };
      } else {
        pos = { x: origin.x + spread, y: origin.y, z: origin.z + row * depthSpacing };
      }

      list.push({
        position: pos,
        rotation: DJ_CROWD_FACING,
        scale: DANCER_SCALE,
        anim: 'IDLE',
        color: [DANCER_BASE_COLOR.r, DANCER_BASE_COLOR.g, DANCER_BASE_COLOR.b],
      });
      spawned++;
    }
    row++;
  }
  return list;
}

function generateSecretDanceRings(baseCount, center, baseRadius, rings = 6) {
  const list = [];
  for (let ring = 0; ring < rings; ring++) {
    const radius = baseRadius + ring * baseRadius * 0.6;
    const scale = DANCER_SCALE * 1.8 ** ring;
    const angleOffset = (ring * Math.PI) / rings;
    const ringCount = baseCount / (ring + 1);
    const step = (2 * Math.PI) / ringCount;

    for (let i = 0; i < ringCount; i++) {
      const angle = i * step + angleOffset;
      const x = center.x + radius * Math.cos(angle);
      const z = center.z + radius * Math.sin(angle);
      const rot = Math.atan2(center.x - x, center.z - z) + Math.PI;

      list.push({
        position: { x, y: center.y - 0.2, z },
        rotation: rot,
        scale,
        anim: 'IDLE',
        color: [DANCER_BASE_COLOR.r, DANCER_BASE_COLOR.g, DANCER_BASE_COLOR.b],
      });
    }
  }
  return list;
}

const initialDancers = generateCrowdFormation(8, DJ_CROWD_ORIGIN, 3, 4, 'X-');

const NPC_CONFIGS = [
  {
    nosecret: true,
    position: { x: HOME_POSITION.x, y: -0.000009999999990684127, z: -141.1088349971244 },
    rotation: 0,
    dialog: 'Check out our quests here',
    movable: false,
    face: 8,
  },
  {
    nosecret: true,
    id: QuestId.ALL_COLORS,
    position: { x: HOME_POSITION.x - 5, y: -0.000009999999992793551, z: -118 },
    rotation: 0,
    dialog: 'Try on all skins',
    movable: false,
  },
  {
    nosecret: true,
    id: QuestId.VISIT_ALL_SECTIONS,
    position: { x: HOME_POSITION.x - 15, y: -0.000009999999992793551, z: -118 },
    rotation: 0,
    dialog: 'Visit all sections',
    movable: false,
  },
  {
    nosecret: true,
    id: QuestId.TUTORIAL,
    position: { x: HOME_POSITION.x - 25, y: -0.000009999999992793551, z: -118 },
    rotation: 0,
    dialog: 'Complete the tutorial at the start',
    movable: false,
  },
  {
    nosecret: true,
    id: QuestId.ALL_TRACKS,
    position: { x: HOME_POSITION.x + 5, y: -0.000009999999992793551, z: -118 },
    rotation: 0,
    dialog: 'Sound ON and request all tracks to the DJ',
    movable: false,
  },
  {
    nosecret: true,
    id: QuestId.VISIT_ALL_WORKS,
    position: { x: HOME_POSITION.x + 15, y: -0.000009999999992793551, z: -118 },
    rotation: 0,
    dialog: 'Scroll through all projects',
    movable: false,
  },
  {
    nosecret: true,
    id: QuestId.ALL_NPCS,
    position: { x: HOME_POSITION.x + 25, y: -0.000009999999992793551, z: -118 },
    rotation: 0,
    dialog: 'Talk to all my friends',
    movable: false,
  },
  {
    position: { x: 82.26201559192977, y: -0.00000999999999756751, z: -40.816847147494016 },
    rotation: 1.5,
    dialog: 'Bring your friends with you',
    movable: true,
  },
  {
    position: { x: 31.77387386063539, y: -0.0000099999999980116, z: -32.366393791382045 },
    rotation: 0.2,
    dialog: 'Feel free to look around',
    movable: true,
  },
  {
    position: { x: 8.084416610172678, y: -0.000009999999998455689, z: -25.192093574810926 },
    rotation: -1.5,
    dialog: "It's dangerous to go alone",
    movable: true,
  },
  {
    position: { x: 66.71047663096925, y: -0.000009999999996235243, z: -62.67831829723049 },
    rotation: 0.3,
    dialog: 'I came for the view',
    movable: true,
  },
  {
    position: { x: 35.41305481716439, y: -0.000009999999996457287, z: -58.64752390514403 },
    rotation: -0.4,
    dialog: 'Thats a big screen, isnt it?',
    movable: true,
  },
  {
    position: { x: -33.051521062319416, y: -0.000009999999994458886, z: -91.25245165024636 },
    rotation: -1.6085823047452463,
    dialog: 'Sound On : DJ Booth is over there',
  },
  {
    position: { x: 134.19366857234337, y: 0.02206310870289807, z: -105.900845004373 },
    rotation: -4.772889490056731,
    dialog: 'Changing skin is my thing',
  },
  {
    position: { x: -450.91949191983997, y: -10, z: -323.6025650638564 },
    rotation: -1.57,
    scale: 100,
    anim: 'IDLE',
    color: [0, 0, 0],
  },
];

export class NPCManager {
  constructor() {
    this.allAvatars = [];
    this.npcTalkedTo = 0;
    this.npcsWithDialog = 0;
    this.npcsMovables = [];
    this.npcsIds = {};
    this.dancers = [];

    eventBus.on(Events.QUEST_COMPLETED, (payload) => {
      this.activateNpcs(payload);
    });

    if (IS_DEBUG && typeof window !== 'undefined') {
      window.addEventListener('keydown', (e) => {
        if (e.key === 'i' && player.avatar) {
          initialDancers.push({
            position: {
              x: player.avatar.position.x,
              y: player.avatar.position.y,
              z: player.avatar.position.z,
            },
            rotation: player.avatar.rotationY,
          });
        }
      });
    }

    eventBus.on(Events.KONAMI_CODE, async () => {
      setSecretUnlocked(true);
      await resolveAudioUnlocked();
      eventBus.emit(Events.NOTIFICATION, {
        type: NOTIFICATION_TYPE.QUEST,
        text: 'Secret Party dance unlocked!',
      });

      const ringConfigs = generateSecretDanceRings(50, WORKS_FOCUS_POSITION, 15);
      player.avatar.position = {
        x: WORKS_FOCUS_POSITION.x,
        y: WORKS_FOCUS_POSITION.y,
        z: WORKS_FOCUS_POSITION.z + 30,
      };
      player.capsule.position.copy(WORKS_FOCUS_POSITION);

      for (let i = 0; i < ringConfigs.length; i++) {
        const cfg = ringConfigs[i];
        avatarFactory.get().then((avatar) => {
          avatar.position = cfg.position;
          avatar.color = cfg.color != null ? cfg.color : [1, 0, 0];
          avatar.rotationY = cfg.rotation + Math.PI;
          avatar.scale = { x: cfg.scale, y: cfg.scale, z: cfg.scale };
          avatar.emissiveAndFaceIndex = [3, 0, 0, Math.round(Math.random() * 6)];
          avatar.animate('TALKING');
          this.dancers.push(avatar);
        });
      }

      for (const id in this.npcsIds) {
        if (this.npcsIds[id].datData.nosecret === true) {
          this.npcsIds[id].visible = false;
          if (this.npcsIds[id]._interaction) {
            this.npcsIds[id]._interaction.active = false;
          }
        }
      }
      for (let i = 0; i < this.allAvatars.length; i++) {
        if (this.allAvatars[i].datData.nosecret === true) {
          this.allAvatars[i].visible = false;
        }
      }

      await audioManager.setNextTrack(null, true, SECRET_TRACK);
    });
  }

  async init() {
    const promptRed = new Color(0xff0033).convertSRGBToLinear();
    const tasks = [];

    for (let i = 0; i < NPC_CONFIGS.length; i++) {
      const cfg = NPC_CONFIGS[i];
      const task = avatarFactory.get().then(async (npc) => {
        npc.position = cfg.position;
        npc.datData = cfg;
        this.allAvatars.push(npc);

        if (cfg.movable === true) {
          npc.movable = true;
          this.npcsMovables.push(npc);
          this.startRandomMovement(npc);
        }
        if (cfg.id != null) {
          this.npcsIds[cfg.id] = npc;
        }
        npc.color = cfg.color != null ? cfg.color : [1, 0, 0];
        npc.rotationY = cfg.rotation + Math.PI;
        const scl = cfg.scale != null ? cfg.scale : 3;
        npc.scale = { x: scl, y: scl, z: scl };
        npc.animate(cfg.anim != null ? cfg.anim : 'WAVING');

        if (cfg.dialog != null) {
          const em = cfg.emissive || [3, 0, 0];
          npc.emissiveAndFaceIndex = [em[0], em[1], em[2], cfg.face ?? 5];
          npc.color = cfg.color || [0.65, 0, 0];
          if (cfg.id == null) {
            this.npcsWithDialog++;
          }

          const iconScale = IS_MOBILE ? 1 : 0.25;
          const interaction = interactionManager.get({
            opacity: 1,
            billboard: true,
            distanceMode: 'XZ',
            distanceTarget: player.avatar.position,
            distance: cfg.distance ?? 5,
            callback: () => {
              if (npc.datData.id == null) {
                npc.color = [COMPLETED_BLUE.r, COMPLETED_BLUE.g, COMPLETED_BLUE.b];
                npc.emissiveAndFaceIndex = [
                  COMPLETED_EMISSIVE.r,
                  COMPLETED_EMISSIVE.g,
                  COMPLETED_EMISSIVE.b,
                  0,
                ];
                npc._dialog.backgroundMesh.material.color = COMPLETED_BLUE;
                npc._interaction.color = [COMPLETED_BLUE.r, COMPLETED_BLUE.g, COMPLETED_BLUE.b];
              }

              if (npc.tween) {
                npc.tween.kill();
                npc.tween = null;
              }
              if (npc.tween2) {
                npc.tween2.kill();
                npc.tween2 = null;
              }

              let diff =
                Math.atan2(
                  player.avatar.position.x - npc.position.x,
                  player.avatar.position.z - npc.position.z
                ) - npc.rotationY;
              if (diff > Math.PI) diff -= Math.PI * 2;
              if (diff < -Math.PI) diff += Math.PI * 2;

              npc.tween2 = gsap.to(npc, {
                rotationY: npc.rotationY + diff,
                duration: 0.5,
              });
              npc.animate('WAVING');
              bubble.setPosition({ x: npc.position.x, z: npc.position.z });

              if (bubble.activatedOnce == null && npc.datData.id == null) {
                this.npcTalkedTo++;
                if (this.npcTalkedTo >= this.npcsWithDialog) {
                  completeQuest(QuestId.ALL_NPCS);
                }
                bubble.activatedOnce = true;
              }

              bubble.visible = true;
              interaction.active = false;
              eventBus.emit(Events.HOVER);
              bubble.hide();
              bubble.show(0.063, 0, 3.5).then(() => {
                if (npc.movable !== true) {
                  npc.tween2 = gsap.to(npc, {
                    rotationY: npc.datData.rotation + Math.PI,
                    duration: 0.5,
                  });
                }
                bubble.visible = false;
                interaction.active = true;
                bubble.hide();
                if (npc.movable === true) {
                  this.startRandomMovement(npc);
                }
                if (npc.activated === true) {
                  npc.animate('TALKING');
                }
              });
            },
            key: ['KeyF'],
            atlas: 'keyboard_f',
            position: {
              x: npc.position.x,
              y: npc.position.y + npc.scale.y + 1 + (IS_MOBILE ? 1 : 0),
              z: npc.position.z,
            },
            scale: { x: iconScale, y: iconScale, z: iconScale },
            color: promptRed,
            source: npc,
          });

          npc._interaction = interaction;
          const bubble = await dialogManager.get(npc, {
            backgroundColor: promptRed.getHex(),
            color: [0, 0, 0],
            text: cfg.dialog,
            billboard: true,
            position: { x: 0, y: 4, z: 0 },
          });
          bubble.visible = false;
          npc._dialog = bubble;
          npc.interaction = interaction;
        }
      });
      tasks.push(task);
    }

    // Crowd dancers in front of the DJ booth
    for (let i = 0; i < initialDancers.length; i++) {
      const cfg = initialDancers[i];
      avatarFactory.get().then((dancer) => {
        dancer.position = cfg.position;
        dancer.color = cfg.color != null ? cfg.color : [1, 0, 0];
        dancer.rotationY = cfg.rotation + Math.PI;
        const scl = cfg.scale != null ? cfg.scale : 3;
        dancer.scale = { x: scl, y: scl, z: scl };
        dancer.animate('TALKING');
        this.dancers.push(dancer);
      });
    }

    await Promise.all(tasks);
  }

  startRandomMovement(npc) {
    if (npc.datData == null) return;
    if (npc.tween) {
      npc.tween.kill();
      npc.tween = null;
    }
    if (npc.tween2) {
      npc.tween2.kill();
      npc.tween2 = null;
    }

    npc.tween = gsap.delayedCall(2 + Math.random() * 4, () => {
      npc.animate('WALK');
      let dest = null;
      let dist = 0;
      while (dist < 8) {
        dest = {
          x: npc.datData.position.x + Math.random() * 20 - 10,
          z: npc.datData.position.z + Math.random() * 20 - 10,
        };
        dist = Math.sqrt((npc.position.x - dest.x) ** 2 + (npc.position.z - dest.z) ** 2);
      }

      const duration = dist / 2;
      const targetRot = Math.atan2(dest.x - npc.position.x, dest.z - npc.position.z);
      npc.tween2 = gsap.to(npc, { rotationY: targetRot, duration: 0.5 });
      npc.tween = gsap.to(npc.position, {
        x: dest.x,
        z: dest.z,
        duration,
        onUpdate: () => {
          if (npc.interaction) {
            npc.interaction.position = {
              x: npc.position.x,
              y: npc.interaction.position.y,
              z: npc.position.z,
            };
          }
        },
        onComplete: () => {
          npc.animate('WAVING');
          npc.tween = gsap.delayedCall(2 + Math.random() * 4, () => {
            this.startRandomMovement(npc);
          });
        },
      });
    });
  }

  setupNpcs() {
    const completed = getCompletedQuests();
    for (let i = 0; i < completed.length; i++) {
      this.activateNpcs({ quest: completed[i] });
    }
  }

  activateNpcs(payload) {
    const npc = this.npcsIds[payload?.quest];
    if (!npc) return;

    npc.color = [COMPLETED_BLUE.r, COMPLETED_BLUE.g, COMPLETED_BLUE.b];
    npc.emissiveAndFaceIndex = [
      COMPLETED_EMISSIVE.r,
      COMPLETED_EMISSIVE.g,
      COMPLETED_EMISSIVE.b,
      7,
    ];
    if (npc._dialog?.backgroundMesh?.material) {
      npc._dialog.backgroundMesh.material.color = COMPLETED_BLUE;
    }
    if (npc._interaction) {
      npc._interaction.color = [COMPLETED_BLUE.r, COMPLETED_BLUE.g, COMPLETED_BLUE.b];
    }
    npc.animate('TALKING');
    npc.activated = true;
  }
}
