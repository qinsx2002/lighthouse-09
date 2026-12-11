import { Skeleton } from 'three/webgpu';

export function mergeSkeletons(skeletons) {
  const bones = [];
  const boneMap = new Map();
  const boneInverses = [];

  for (let s = 0; s < skeletons.length; s++) {
    const skel = skeletons[s];
    for (let i = 0; i < skel.bones.length; i++) {
      const bone = skel.bones[i];
      if (!boneMap.has(bone.name)) {
        boneMap.set(bone.name, bones.length);
        boneInverses[bones.length] = skel.boneInverses[i].clone();
        bones.push(bone);
      }
    }
  }

  return {
    skeleton: new Skeleton(bones, boneInverses),
    boneMap,
  };
}

export function updateSkinIndices(geometry, skeleton, boneMap) {
  const arr = geometry.attributes.skinIndex.array;
  for (let i = 0; i < arr.length; i++) {
    const boneName = skeleton.bones[arr[i]]?.name;
    if (boneName != null) {
      const mapped = boneMap.get(boneName);
      if (mapped !== undefined) {
        arr[i] = mapped;
      }
    }
  }
}

export function updateRootSkeleton(root, existingBoneMap = null) {
  const skeletons = [];
  const skinnedMeshes = [];
  root.traverse((obj) => {
    if (obj.type === 'SkinnedMesh') {
      skeletons.push(obj.skeleton);
      skinnedMeshes.push(obj);
    }
  });
  const { skeleton, boneMap } = mergeSkeletons(skeletons);
  const targetMap = existingBoneMap ?? boneMap;
  for (let i = 0; i < skinnedMeshes.length; i++) {
    const mesh = skinnedMeshes[i];
    updateSkinIndices(mesh.geometry, mesh.skeleton, targetMap);
  }
  return { mergedSkeleton: skeleton, boneMap };
}
