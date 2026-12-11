import {
  AnimationClip,
  ObjectLoader,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import skeletonData from '../data/mixamoSkeleton.json' with { type: 'json' };

const MIXAMO_VRM_BONE_MAP = skeletonData.boneMap;
const referenceArmature = new ObjectLoader().parse(skeletonData.referenceSkeleton);

export function retargetMixamoClipToVRM(_scene, vrm, clipJson, applyRestPose = false) {
  const clip = AnimationClip.parse(clipJson);
  const tracks = [];
  const restRotationInverse = new Quaternion();
  const parentRestWorldRotation = new Quaternion();
  const tempQuat = new Quaternion();
  const tempVec = new Vector3();

  const motionHipsHeight = referenceArmature
    .getObjectByName('mixamorigHips')
    .getWorldPosition(tempVec).y;
  const vrmHipsY = vrm.humanoid?.getNormalizedBoneNode('hips').getWorldPosition(tempVec).y;
  const vrmRootY = vrm.scene.getWorldPosition(tempVec).y;
  const hipsPositionScale = Math.abs(vrmHipsY - vrmRootY) / motionHipsHeight;

  clip.tracks.forEach((track) => {
    const [mixamoRigName, propertyName] = track.name.split('.');
    const vrmBoneName = MIXAMO_VRM_BONE_MAP[mixamoRigName];
    const vrmNodeName = vrm.humanoid?.getNormalizedBoneNode(vrmBoneName)?.name;

    if (vrmNodeName == null) return;

    if (track instanceof QuaternionKeyframeTrack) {
      if (applyRestPose) {
        for (let i = 0; i < track.values.length; i += 4) {
          const flat = track.values.slice(i, i + 4);
          tempQuat.fromArray(flat);
          tempQuat.premultiply(parentRestWorldRotation).multiply(restRotationInverse);
          tempQuat.toArray(flat);
          for (let j = 0; j < 4; j++) {
            track.values[i + j] = flat[j];
          }
        }
      }
      tracks.push(
        new QuaternionKeyframeTrack(
          `${vrmNodeName}.${propertyName}`,
          track.times,
          track.values.map((v, i) => (vrm.meta?.metaVersion === '0' && i % 2 === 0 ? -v : v))
        )
      );
    } else if (track instanceof VectorKeyframeTrack) {
      const scaledValues = track.values.map(
        (v, i) => (vrm.meta?.metaVersion === '0' && i % 3 !== 1 ? -v : v) * hipsPositionScale
      );
      tracks.push(new VectorKeyframeTrack(`${vrmNodeName}.${propertyName}`, track.times, scaledValues));
    }
  });

  return new AnimationClip('vrmAnimation', clip.duration, tracks);
}
