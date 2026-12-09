import { Euler, Skeleton, Vector3 } from 'three';
import { BinPacker } from './BinPacker.js';
import { retargetMixamoClipToVRM } from './MixamoRetarget.js';

const ATLAS_MAX_WIDTH = 4096;
const ATLAS_MAX_HEIGHT = 2048;

const savedPos = new Vector3();
const savedRot = new Euler();
const savedScale = new Vector3();

export class VRMBakerBase {
  constructor() {
    this.packer = new BinPacker(ATLAS_MAX_WIDTH, ATLAS_MAX_HEIGHT);
    this.packer.init(ATLAS_MAX_WIDTH, ATLAS_MAX_HEIGHT);
    this.jsonAnimation = [];
  }

  setAnimationJson(animations) {
    this.jsonAnimation = animations;
  }

  prepare(vrm) {
    const clips = this.prepareAnimations(vrm);
    const { mergedSkeleton, boneMap } = this.updateSkeleton(vrm.scene);
    vrm.springBoneManager = null;
    vrm.update(0);
    return this.bakeAll(vrm, clips, mergedSkeleton, boneMap);
  }

  updateSkeleton(root, existingBoneMap = null) {
    const skeletons = [];
    const skinnedMeshes = [];
    root.traverse((obj) => {
      if (obj.type === 'SkinnedMesh') {
        skeletons.push(obj.skeleton);
        skinnedMeshes.push(obj);
      }
    });
    const { skeleton, boneMap } = this.mergeSkeletons(skeletons);
    skinnedMeshes.forEach((mesh) => {
      this.updateSkinIndices(mesh.geometry, mesh.skeleton, existingBoneMap ?? boneMap);
    });
    return { mergedSkeleton: skeleton, boneMap };
  }

  prepareAnimations(vrm) {
    let hasSkinned = false;
    savedPos.copy(vrm.scene.position);
    savedRot.copy(vrm.scene.rotation);
    savedScale.copy(vrm.scene.scale);

    vrm.scene.position.set(0, 0, 0);
    vrm.scene.rotation.set(0, 0, 0);
    vrm.scene.scale.set(1, 1, 1);

    vrm.scene.traverse((obj) => {
      if (obj.type === 'SkinnedMesh') hasSkinned = true;
    });

    const clips = [];
    if (hasSkinned) {
      for (let i = 0; i < this.jsonAnimation.length; i++) {
        const entry = this.jsonAnimation[i];
        const retargeted = retargetMixamoClipToVRM(vrm.scene, vrm, entry.clip);
        retargeted.name = entry.name;
        retargeted.loop = entry.emote.loop === true;
        retargeted.emote = entry.emote;
        clips.push(retargeted);
      }
    }

    vrm.scene.position.copy(savedPos);
    vrm.scene.rotation.copy(savedRot);
    vrm.scene.scale.copy(savedScale);
    return clips;
  }

  mergeSkeletons(skeletons) {
    const bones = [];
    const boneMap = new Map();
    const boneInverses = [];

    skeletons.forEach((skel) => {
      for (let i = 0; i < skel.bones.length; i++) {
        const bone = skel.bones[i];
        if (!boneMap.has(bone.name)) {
          boneMap.set(bone.name, bones.length);
          boneInverses[bones.length] = skel.boneInverses[i].clone();
          bones.push(bone);
        }
      }
    });

    return {
      skeleton: new Skeleton(bones, boneInverses),
      boneMap,
    };
  }

  updateSkinIndices(geometry, skeleton, boneMap) {
    const arr = geometry.attributes.skinIndex.array;
    for (let i = 0; i < arr.length; i++) {
      const boneName = skeleton.bones[arr[i]]?.name;
      if (boneName != null) {
        arr[i] = boneMap.get(boneName);
      }
    }
  }
}
