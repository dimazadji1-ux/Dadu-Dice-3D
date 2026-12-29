import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { TraySurfaceId } from '../types/dice';
import {
  createContactShadowTexture,
  createTraySurfaceTextures,
  createWalnutTexture,
  type SurfaceTextureSet,
} from './textures';

export const TRAY_INNER_WIDTH = 9.2;
export const TRAY_INNER_DEPTH = 6.8;
export const TRAY_WALL_HEIGHT = 1.15;
export const TRAY_WALL_THICKNESS = 0.62;
export const TRAY_FLOOR_Y = 0;

export interface BuiltTray {
  group: THREE.Group;
  floorBody: CANNON.Body;
  wallBodies: CANNON.Body[];
  bedMaterial: THREE.MeshStandardMaterial;
  setSurface: (surfaceId: TraySurfaceId) => void;
  dispose: () => void;
}

/**
 * Builds a handcrafted composite walnut & brushed-brass dice tray with
 * 4 rounded bevel rails, corner brass brackets, brass dome rivets,
 * recessed inlay trim, swappable bed PBR texture, and contact shadow.
 */
export function buildDiceTray(
  initialSurface: TraySurfaceId,
  floorPhysMat: CANNON.Material,
  wallPhysMat: CANNON.Material,
  anisotropy: number,
): BuiltTray {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const surfaceCache = new Map<TraySurfaceId, SurfaceTextureSet>();

  const getTex = (id: TraySurfaceId): SurfaceTextureSet => {
    let set = surfaceCache.get(id);
    if (!set) {
      set = createTraySurfaceTextures(id, anisotropy);
      surfaceCache.set(id, set);
    }
    return set;
  };

  // Studio dark slate tabletop extending toward horizon fog
  const tableGeo = new THREE.PlaneGeometry(48, 48);
  const tableMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#181B1F'),
    roughness: 0.88,
    metalness: 0.04,
  });
  const tableMesh = new THREE.Mesh(tableGeo, tableMat);
  tableMesh.rotation.x = -Math.PI / 2;
  tableMesh.position.y = -0.34;
  tableMesh.receiveShadow = true;
  group.add(tableMesh);
  disposables.push(tableGeo, tableMat);

  // Soft contact shadow directly beneath the tray
  const outerW = TRAY_INNER_WIDTH + TRAY_WALL_THICKNESS * 2;
  const outerD = TRAY_INNER_DEPTH + TRAY_WALL_THICKNESS * 2;
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(outerW * 1.28, outerD * 1.32);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.32;
  group.add(shadowPlane);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  // Outer tray walnut plinth base
  const walnut = createWalnutTexture(anisotropy);
  disposables.push(walnut.map, walnut.bumpMap);

  const walnutMat = new THREE.MeshStandardMaterial({
    map: walnut.map,
    bumpMap: walnut.bumpMap,
    bumpScale: 0.03,
    roughness: 0.44,
    metalness: 0.04,
  });
  disposables.push(walnutMat);

  const baseGeo = new RoundedBoxGeometry(outerW + 0.14, 0.34, outerD + 0.14, 2, 0.08);
  const baseMesh = new THREE.Mesh(baseGeo, walnutMat);
  baseMesh.position.y = -0.17;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);
  disposables.push(baseGeo);

  // Swappable recessed rolling bed
  const initialTex = getTex(initialSurface);
  const bedMat = new THREE.MeshStandardMaterial({
    map: initialTex.map,
    bumpMap: initialTex.bumpMap,
    bumpScale: initialSurface === 'felt' ? 0.02 : 0.035,
    roughnessMap: initialTex.roughnessMap,
    roughness: initialSurface === 'marmer' ? 0.22 : initialSurface === 'kayu' ? 0.55 : 0.88,
    metalness: initialSurface === 'marmer' ? 0.08 : 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(bedMat);

  const bedGeo = new THREE.PlaneGeometry(TRAY_INNER_WIDTH + 0.04, TRAY_INNER_DEPTH + 0.04);
  const bedMesh = new THREE.Mesh(bedGeo, bedMat);
  bedMesh.rotation.x = -Math.PI / 2;
  bedMesh.position.y = TRAY_FLOOR_Y;
  bedMesh.receiveShadow = true;
  group.add(bedMesh);
  disposables.push(bedGeo);

  // Brushed brass inner inlay trim framing the rolling bed
  const brassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#C89D4C'),
    metalness: 0.92,
    roughness: 0.28,
    envMapIntensity: 1.2,
  });
  disposables.push(brassMat);

  const trimThickness = 0.075;
  const trimHeight = 0.03;
  const trimHGeo = new THREE.BoxGeometry(TRAY_INNER_WIDTH, trimHeight, trimThickness);
  const trimVGeo = new THREE.BoxGeometry(trimThickness, trimHeight, TRAY_INNER_DEPTH);
  disposables.push(trimHGeo, trimVGeo);

  const trimSpecs: { geo: THREE.BufferGeometry; x: number; z: number }[] = [
    { geo: trimHGeo, x: 0, z: -TRAY_INNER_DEPTH / 2 + trimThickness / 2 },
    { geo: trimHGeo, x: 0, z: TRAY_INNER_DEPTH / 2 - trimThickness / 2 },
    { geo: trimVGeo, x: -TRAY_INNER_WIDTH / 2 + trimThickness / 2, z: 0 },
    { geo: trimVGeo, x: TRAY_INNER_WIDTH / 2 - trimThickness / 2, z: 0 },
  ];
  for (const s of trimSpecs) {
    const m = new THREE.Mesh(s.geo, brassMat);
    m.position.set(s.x, 0.015, s.z);
    m.receiveShadow = true;
    group.add(m);
  }

  // 4 beveled walnut side rails
  const railH = TRAY_WALL_HEIGHT;
  const northSouthGeo = new RoundedBoxGeometry(outerW, railH, TRAY_WALL_THICKNESS, 2, 0.09);
  const eastWestGeo = new RoundedBoxGeometry(TRAY_WALL_THICKNESS, railH, TRAY_INNER_DEPTH + 0.08, 2, 0.09);
  disposables.push(northSouthGeo, eastWestGeo);

  const railSpecs = [
    { geo: northSouthGeo, x: 0, z: -(TRAY_INNER_DEPTH + TRAY_WALL_THICKNESS) / 2 },
    { geo: northSouthGeo, x: 0, z: (TRAY_INNER_DEPTH + TRAY_WALL_THICKNESS) / 2 },
    { geo: eastWestGeo, x: -(TRAY_INNER_WIDTH + TRAY_WALL_THICKNESS) / 2, z: 0 },
    { geo: eastWestGeo, x: (TRAY_INNER_WIDTH + TRAY_WALL_THICKNESS) / 2, z: 0 },
  ];
  for (const r of railSpecs) {
    const m = new THREE.Mesh(r.geo, walnutMat);
    m.position.set(r.x, railH / 2 - 0.02, r.z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // 4 brushed brass corner protector caps & dome rivets
  const cornerCapGeo = new RoundedBoxGeometry(0.76, 0.14, 0.76, 2, 0.03);
  const rivetGeo = new THREE.SphereGeometry(0.055, 12, 8);
  disposables.push(cornerCapGeo, rivetGeo);

  const sx = [-1, 1];
  const sz = [-1, 1];
  const cornerX = (TRAY_INNER_WIDTH + TRAY_WALL_THICKNESS) / 2;
  const cornerZ = (TRAY_INNER_DEPTH + TRAY_WALL_THICKNESS) / 2;
  for (const ix of sx) {
    for (const iz of sz) {
      const cap = new THREE.Mesh(cornerCapGeo, brassMat);
      cap.position.set(ix * cornerX, railH - 0.05, iz * cornerZ);
      cap.castShadow = true;
      cap.receiveShadow = true;
      group.add(cap);

      const rivet = new THREE.Mesh(rivetGeo, brassMat);
      rivet.position.set(ix * cornerX, railH + 0.025, iz * cornerZ);
      rivet.scale.set(1, 0.55, 1);
      group.add(rivet);
    }
  }

  // Brass side handle plates on left/right rails (decorative architectural detail)
  const plateGeo = new RoundedBoxGeometry(0.07, 0.34, 1.45, 2, 0.02);
  disposables.push(plateGeo);
  for (const ix of sx) {
    const plate = new THREE.Mesh(plateGeo, brassMat);
    plate.position.set(ix * (outerW / 2 + 0.01), railH * 0.48, 0);
    plate.castShadow = true;
    group.add(plate);
  }

  // Physics floor plane
  const floorBody = new CANNON.Body({
    mass: 0,
    material: floorPhysMat,
    shape: new CANNON.Plane(),
  });
  floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  floorBody.position.set(0, TRAY_FLOOR_Y, 0);
  (floorBody as CANNON.Body & { userData?: { kind: string } }).userData = { kind: 'tray' };

  // Physics inner boundary walls (tall invisible guard extension so dice never jump out)
  const physWallH = 6.0;
  const wallT = 0.8;
  const wallConfigs = [
    { x: 0, z: -(TRAY_INNER_DEPTH / 2 + wallT / 2), w: TRAY_INNER_WIDTH + wallT * 2, d: wallT },
    { x: 0, z: TRAY_INNER_DEPTH / 2 + wallT / 2, w: TRAY_INNER_WIDTH + wallT * 2, d: wallT },
    { x: -(TRAY_INNER_WIDTH / 2 + wallT / 2), z: 0, w: wallT, d: TRAY_INNER_DEPTH + wallT * 2 },
    { x: TRAY_INNER_WIDTH / 2 + wallT / 2, z: 0, w: wallT, d: TRAY_INNER_DEPTH + wallT * 2 },
  ];

  const wallBodies = wallConfigs.map((cfg) => {
    const body = new CANNON.Body({
      mass: 0,
      material: wallPhysMat,
      shape: new CANNON.Box(new CANNON.Vec3(cfg.w / 2, physWallH / 2, cfg.d / 2)),
    });
    body.position.set(cfg.x, physWallH / 2 - 0.1, cfg.z);
    (body as CANNON.Body & { userData?: { kind: string } }).userData = { kind: 'wall' };
    return body;
  });

  const setSurface = (surfaceId: TraySurfaceId) => {
    const tex = getTex(surfaceId);
    bedMat.map = tex.map;
    bedMat.bumpMap = tex.bumpMap;
    bedMat.roughnessMap = tex.roughnessMap ?? null;
    bedMat.bumpScale = surfaceId === 'felt' ? 0.022 : surfaceId === 'kulit' ? 0.035 : surfaceId === 'kayu' ? 0.028 : 0.015;
    bedMat.roughness = surfaceId === 'marmer' ? 0.24 : surfaceId === 'kayu' ? 0.56 : surfaceId === 'kulit' ? 0.72 : 0.94;
    bedMat.metalness = surfaceId === 'marmer' ? 0.08 : 0.02;
    bedMat.needsUpdate = true;
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
    surfaceCache.forEach((s) => {
      s.map.dispose();
      s.bumpMap.dispose();
      s.roughnessMap?.dispose();
    });
    surfaceCache.clear();
  };

  return { group, floorBody, wallBodies, bedMaterial: bedMat, setSurface, dispose };
}
