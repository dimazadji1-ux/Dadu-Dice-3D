import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

interface ArticulatedFinger {
  proximal: THREE.Group;
  distal: THREE.Group;
  baseCurl: number;
}

export interface BuiltHandRig {
  root: THREE.Group;
  wrist: THREE.Group;
  releasePoint: THREE.Object3D;
  /** Sets hand curl amount: 0 = wide open palm, 1 = tightly cupped holding dice. */
  setCup: (amount: number) => void;
  /** Sets wrist tilt/pitch for shake and forward toss follow-through. */
  setWristPitch: (pitch: number, roll?: number) => void;
  /** Adjusts uniform fade opacity for smooth entry and exit. */
  setOpacity: (opacity: number) => void;
  dispose: () => void;
}

/**
 * Builds a clean, well-proportioned composite articulated 3D hand & cuffed forearm
 * for the tabletop dice throw animation. Uses lightweight MeshStandardMaterial
 * so shadows and motion remain silky smooth across GPUs and mobile previews.
 */
export function buildThrowingHand(): BuiltHandRig {
  const root = new THREE.Group();
  root.visible = false;

  const disposables: { dispose: () => void }[] = [];

  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D9AC8B'),
    roughness: 0.72,
    metalness: 0.02,
    transparent: true,
    opacity: 1,
  });

  const sleeveMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2A333E'),
    roughness: 0.86,
    metalness: 0.04,
    transparent: true,
    opacity: 1,
  });

  const cuffMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#E8E1D3'),
    roughness: 0.78,
    metalness: 0.02,
    transparent: true,
    opacity: 1,
  });

  const buttonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#C89D4C'),
    roughness: 0.3,
    metalness: 0.88,
    transparent: true,
    opacity: 1,
  });

  disposables.push(skinMat, sleeveMat, cuffMat, buttonMat);

  const allMaterials = [skinMat, sleeveMat, cuffMat, buttonMat];

  // Forearm angled neatly back along -Z so +Z always faces the throw direction into the tray
  const forearmGeo = new RoundedBoxGeometry(0.92, 0.72, 2.2, 2, 0.22);
  const forearmMesh = new THREE.Mesh(forearmGeo, sleeveMat);
  forearmMesh.position.set(0, 0.02, -1.75);
  forearmMesh.castShadow = true;
  forearmMesh.receiveShadow = false;
  root.add(forearmMesh);
  disposables.push(forearmGeo);

  // Linen shirt cuff emerging from jacket sleeve
  const cuffGeo = new RoundedBoxGeometry(0.84, 0.64, 0.34, 2, 0.14);
  const cuffMesh = new THREE.Mesh(cuffGeo, cuffMat);
  cuffMesh.position.set(0, 0.01, -0.72);
  cuffMesh.castShadow = true;
  root.add(cuffMesh);
  disposables.push(cuffGeo);

  // Brass cuff button accent
  const btnGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10);
  const btnMesh = new THREE.Mesh(btnGeo, buttonMat);
  btnMesh.rotation.z = Math.PI / 2;
  btnMesh.position.set(0.43, -0.02, -0.72);
  root.add(btnMesh);
  disposables.push(btnGeo);

  // Wrist pivot positioned at origin (0, 0, 0)
  const wrist = new THREE.Group();
  root.add(wrist);

  // Rounded wrist joint
  const wristGeo = new RoundedBoxGeometry(0.76, 0.52, 0.42, 2, 0.16);
  const wristMesh = new THREE.Mesh(wristGeo, skinMat);
  wristMesh.position.set(0, 0, -0.25);
  wristMesh.castShadow = true;
  wrist.add(wristMesh);
  disposables.push(wristGeo);

  // Palm body (slightly wider toward knuckles, facing downward/inward to cup dice)
  const palmGeo = new RoundedBoxGeometry(1.12, 0.34, 1.02, 2, 0.14);
  const palmMesh = new THREE.Mesh(palmGeo, skinMat);
  palmMesh.position.set(0, -0.02, 0.34);
  palmMesh.castShadow = true;
  wrist.add(palmMesh);
  disposables.push(palmGeo);

  // Release point sits right beneath the palm center where dice emerge
  const releasePoint = new THREE.Object3D();
  releasePoint.position.set(0, -0.35, 0.55);
  wrist.add(releasePoint);

  // 4 articulated fingers (index -> pinky)
  const fingerSpecs = [
    { x: 0.42, len1: 0.46, len2: 0.38, width: 0.21, zOffset: 0.78, baseCurl: 0.04 },
    { x: 0.14, len1: 0.54, len2: 0.42, width: 0.22, zOffset: 0.82, baseCurl: 0.02 },
    { x: -0.14, len1: 0.5, len2: 0.39, width: 0.21, zOffset: 0.8, baseCurl: 0.06 },
    { x: -0.4, len1: 0.4, len2: 0.32, width: 0.18, zOffset: 0.73, baseCurl: 0.12 },
  ];

  const fingers: ArticulatedFinger[] = [];

  for (const spec of fingerSpecs) {
    const proximal = new THREE.Group();
    proximal.position.set(spec.x, 0.01, spec.zOffset);
    wrist.add(proximal);

    const seg1Geo = new RoundedBoxGeometry(spec.width, 0.22, spec.len1, 2, 0.08);
    const seg1 = new THREE.Mesh(seg1Geo, skinMat);
    seg1.position.set(0, 0, spec.len1 * 0.46);
    seg1.castShadow = true;
    proximal.add(seg1);
    disposables.push(seg1Geo);

    const distal = new THREE.Group();
    distal.position.set(0, 0, spec.len1 * 0.88);
    proximal.add(distal);

    const seg2Geo = new RoundedBoxGeometry(spec.width * 0.9, 0.2, spec.len2, 2, 0.075);
    const seg2 = new THREE.Mesh(seg2Geo, skinMat);
    seg2.position.set(0, 0, spec.len2 * 0.45);
    seg2.castShadow = true;
    distal.add(seg2);
    disposables.push(seg2Geo);

    fingers.push({ proximal, distal, baseCurl: spec.baseCurl });
  }

  // Articulated thumb on the +X side
  const thumbBase = new THREE.Group();
  thumbBase.position.set(0.54, -0.05, 0.24);
  thumbBase.rotation.y = 0.62;
  wrist.add(thumbBase);

  const thumbSeg1Geo = new RoundedBoxGeometry(0.24, 0.22, 0.44, 2, 0.08);
  const thumbSeg1 = new THREE.Mesh(thumbSeg1Geo, skinMat);
  thumbSeg1.position.set(0, 0, 0.2);
  thumbSeg1.castShadow = true;
  thumbBase.add(thumbSeg1);
  disposables.push(thumbSeg1Geo);

  const thumbDistal = new THREE.Group();
  thumbDistal.position.set(0, 0, 0.38);
  thumbBase.add(thumbDistal);

  const thumbSeg2Geo = new RoundedBoxGeometry(0.21, 0.2, 0.34, 2, 0.075);
  const thumbSeg2 = new THREE.Mesh(thumbSeg2Geo, skinMat);
  thumbSeg2.position.set(0, 0, 0.16);
  thumbSeg2.castShadow = true;
  thumbDistal.add(thumbSeg2);
  disposables.push(thumbSeg2Geo);

  const setCup = (amount: number) => {
    const c = Math.max(0, Math.min(1, amount));
    // Cup downward (+X rotation bends fingers toward -Y under palm)
    for (const f of fingers) {
      f.proximal.rotation.x = THREE.MathUtils.lerp(-0.14 + f.baseCurl, 0.92 + f.baseCurl, c);
      f.distal.rotation.x = THREE.MathUtils.lerp(-0.08, 1.05, c);
    }
    thumbBase.rotation.x = THREE.MathUtils.lerp(-0.12, 0.62, c);
    thumbBase.rotation.z = THREE.MathUtils.lerp(-0.18, 0.32, c);
    thumbDistal.rotation.x = THREE.MathUtils.lerp(-0.05, 0.72, c);
  };

  const setWristPitch = (pitch: number, roll = 0) => {
    wrist.rotation.x = pitch;
    wrist.rotation.z = roll;
  };

  const setOpacity = (opacity: number) => {
    const clamped = Math.max(0, Math.min(1, opacity));
    const isTransparent = clamped < 0.999;
    for (const mat of allMaterials) {
      mat.opacity = clamped;
      mat.depthWrite = !isTransparent;
    }
    root.visible = clamped > 0.02;
  };

  setCup(0.8);

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    root,
    wrist,
    releasePoint,
    setCup,
    setWristPitch,
    setOpacity,
    dispose,
  };
}
