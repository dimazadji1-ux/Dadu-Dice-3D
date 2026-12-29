import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { DiceFinish, DiceSides } from '../types/dice';
import {
  createD4FaceTexture,
  createD6PipTextures,
  createPolyNumeralTexture,
} from './textures';

export interface DiceFaceInfo {
  value: number;
  normal: THREE.Vector3;
}

export interface DiceApexInfo {
  value: number;
  position: THREE.Vector3;
}

export interface BuiltDieAsset {
  group: THREE.Group;
  shape: CANNON.Shape;
  faces: DiceFaceInfo[];
  apexes?: DiceApexInfo[];
  isD4?: boolean;
  disposables: { dispose: () => void }[];
  bodyMaterials: THREE.MeshStandardMaterial[];
}

export const DIE_BASE_RADIUS = 0.62;

/** Builds a realistic composite D6 with RoundedBox beveled body + 6 recessed pip overlays. */
function buildD6(finish: DiceFinish, anisotropy: number): BuiltDieAsset {
  const size = 1.04;
  const half = size * 0.5;
  const bevel = size * 0.145;
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const bodyGeo = new RoundedBoxGeometry(size, size, size, 2, bevel);
  disposables.push(bodyGeo);

  const bodyMat = createDieBodyMaterial(finish);
  disposables.push(bodyMat);

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Opposite faces sum to 7 (standard Western die)
  // +Y: 1, -Y: 6, +Z: 2, -Z: 5, +X: 3, -X: 4
  const faceDefs: { value: number; pos: [number, number, number]; rot: [number, number, number]; normal: THREE.Vector3 }[] = [
    { value: 1, pos: [0, half + 0.002, 0], rot: [-Math.PI / 2, 0, 0], normal: new THREE.Vector3(0, 1, 0) },
    { value: 6, pos: [0, -half - 0.002, 0], rot: [Math.PI / 2, 0, 0], normal: new THREE.Vector3(0, -1, 0) },
    { value: 2, pos: [0, 0, half + 0.002], rot: [0, 0, 0], normal: new THREE.Vector3(0, 0, 1) },
    { value: 5, pos: [0, 0, -half - 0.002], rot: [0, Math.PI, 0], normal: new THREE.Vector3(0, 0, -1) },
    { value: 3, pos: [half + 0.002, 0, 0], rot: [0, Math.PI / 2, 0], normal: new THREE.Vector3(1, 0, 0) },
    { value: 4, pos: [-half - 0.002, 0, 0], rot: [0, -Math.PI / 2, 0], normal: new THREE.Vector3(-1, 0, 0) },
  ];

  const planeSize = size - bevel * 1.1;
  const planeGeo = new THREE.PlaneGeometry(planeSize, planeSize);
  disposables.push(planeGeo);

  for (const def of faceDefs) {
    const tex = createD6PipTextures(def.value, finish, anisotropy);
    disposables.push(tex.map, tex.bumpMap);

    const pipMat = new THREE.MeshStandardMaterial({
      map: tex.map,
      bumpMap: tex.bumpMap,
      bumpScale: 0.025,
      roughness: finish.id === 'kuningan' ? 0.55 : 0.72,
      metalness: finish.id === 'kuningan' ? 0.25 : 0.02,
      transparent: true,
      alphaTest: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    disposables.push(pipMat);

    const decal = new THREE.Mesh(planeGeo, pipMat);
    decal.position.set(...def.pos);
    decal.rotation.set(...def.rot);
    decal.receiveShadow = false;
    group.add(decal);
  }

  const shape = new CANNON.Box(new CANNON.Vec3(half, half, half));
  return {
    group,
    shape,
    faces: faceDefs.map((d) => ({ value: d.value, normal: d.normal })),
    disposables,
    bodyMaterials: [bodyMat],
  };
}

function createDieBodyMaterial(finish: DiceFinish): THREE.MeshStandardMaterial {
  const isGlass = Boolean(finish.transparent && finish.transmission);
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(finish.bodyColor),
    roughness: isGlass ? 0.14 : finish.roughness,
    metalness: finish.metalness,
    envMapIntensity: finish.metalness > 0.5 ? 1.25 : 0.95,
    transparent: isGlass,
    opacity: isGlass ? (finish.opacity ?? 0.88) : 1,
    side: THREE.FrontSide,
  });
}

/** Ensures a polygon's winding order points outward away from the origin. */
function orientOutward(verts: THREE.Vector3[], face: number[]): number[] {
  const v0 = verts[face[0]];
  const v1 = verts[face[1]];
  const v2 = verts[face[2]];
  const e1 = new THREE.Vector3().subVectors(v1, v0);
  const e2 = new THREE.Vector3().subVectors(v2, v0);
  const normal = new THREE.Vector3().crossVectors(e1, e2);
  const centroid = new THREE.Vector3();
  for (const idx of face) centroid.add(verts[idx]);
  centroid.divideScalar(face.length);
  if (normal.dot(centroid) < 0) {
    return [...face].reverse();
  }
  return [...face];
}

/** Builds a clean polyhedral die from raw vertices + polygonal faces with matching physics ConvexPolyhedron. */
function buildPolyDie(
  rawVerts: THREE.Vector3[],
  rawFaces: number[][],
  radius: number,
  finish: DiceFinish,
  anisotropy: number,
  sides: DiceSides,
  fontScale: number,
  useD4ApexLabels = false,
): BuiltDieAsset {
  // Normalize all vertices to desired circumradius (roughly matching D6 scale)
  let maxLen = 0;
  for (const v of rawVerts) maxLen = Math.max(maxLen, v.length());
  const verts = rawVerts.map((v) => v.clone().multiplyScalar(radius / maxLen));

  const faces = rawFaces.map((f) => orientOutward(verts, f));
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // Build flat-shaded BufferGeometry for main solid body
  const positions: number[] = [];
  const uvs: number[] = [];
  const faceInfos: DiceFaceInfo[] = [];

  for (let fIdx = 0; fIdx < faces.length; fIdx++) {
    const face = faces[fIdx];
    const v0 = verts[face[0]];
    const v1 = verts[face[1]];
    const v2 = verts[face[2]];
    const e1 = new THREE.Vector3().subVectors(v1, v0);
    const e2 = new THREE.Vector3().subVectors(v2, v0);
    const normal = new THREE.Vector3().crossVectors(e1, e2).normalize();

    faceInfos.push({ value: fIdx + 1, normal });

    // Fan-triangulate polygon
    for (let i = 1; i < face.length - 1; i++) {
      const a = verts[face[0]];
      const b = verts[face[i]];
      const c = verts[face[i + 1]];
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      uvs.push(0, 0, 1, 0, 0.5, 1);
    }
  }

  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bodyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  bodyGeo.computeVertexNormals();
  disposables.push(bodyGeo);

  const bodyMat = createDieBodyMaterial(finish);
  disposables.push(bodyMat);

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Subtle inlaid chamfer edge wireframe so faceted silhouettes catch definition
  const edgesGeo = new THREE.EdgesGeometry(bodyGeo, 15);
  disposables.push(edgesGeo);
  const edgesMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(finish.id === 'kuningan' ? '#6D4F18' : finish.pipColor),
    transparent: true,
    opacity: finish.id === 'obsidian' ? 0.28 : 0.16,
  });
  disposables.push(edgesMat);
  group.add(new THREE.LineSegments(edgesGeo, edgesMat));

  // Add crisp per-face numeral decal aligned on each face tangent plane
  const upRef = new THREE.Vector3(0, 1, 0);
  const altRef = new THREE.Vector3(0, 0, 1);

  const d4VertexValues = [1, 2, 3, 4];

  for (let fIdx = 0; fIdx < faces.length; fIdx++) {
    const face = faces[fIdx];
    const normal = faceInfos[fIdx].normal;
    const centroid = new THREE.Vector3();
    for (const idx of face) centroid.add(verts[idx]);
    centroid.divideScalar(face.length);

    if (useD4ApexLabels) {
      // Map face triangle into its own local 2D plane matching vertex positions
      const v0 = verts[face[0]];
      const v1 = verts[face[1]];
      const v2 = verts[face[2]];

      const xAxis = new THREE.Vector3().subVectors(v1, v0).normalize();
      const yAxis = new THREE.Vector3().crossVectors(normal, xAxis).normalize();

      const localPts = [v0, v1, v2].map((v) => {
        const rel = new THREE.Vector3().subVectors(v, centroid);
        return new THREE.Vector2(rel.dot(xAxis), rel.dot(yAxis));
      });
      const maxSpan = Math.max(
        ...localPts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))),
      ) * 2.3;

      const faceUVs: [[number, number], [number, number], [number, number]] = [
        [localPts[0].x / maxSpan + 0.5, localPts[0].y / maxSpan + 0.5],
        [localPts[1].x / maxSpan + 0.5, localPts[1].y / maxSpan + 0.5],
        [localPts[2].x / maxSpan + 0.5, localPts[2].y / maxSpan + 0.5],
      ];

      const labels: [string, string, string] = [
        String(d4VertexValues[face[0]]),
        String(d4VertexValues[face[1]]),
        String(d4VertexValues[face[2]]),
      ];

      const tex = createD4FaceTexture(labels, faceUVs, finish, anisotropy);
      disposables.push(tex);

      const dGeo = new THREE.BufferGeometry();
      const off = normal.clone().multiplyScalar(0.004);
      dGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [
            v0.x + off.x, v0.y + off.y, v0.z + off.z,
            v1.x + off.x, v1.y + off.y, v1.z + off.z,
            v2.x + off.x, v2.y + off.y, v2.z + off.z,
          ],
          3,
        ),
      );
      dGeo.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(
          [
            faceUVs[0][0], faceUVs[0][1],
            faceUVs[1][0], faceUVs[1][1],
            faceUVs[2][0], faceUVs[2][1],
          ],
          2,
        ),
      );
      dGeo.computeVertexNormals();
      disposables.push(dGeo);

      const dMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.04,
        roughness: 0.72,
        metalness: finish.id === 'kuningan' ? 0.25 : 0.02,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      disposables.push(dMat);
      group.add(new THREE.Mesh(dGeo, dMat));
      continue;
    }

    // Standard single centered numeral per face
    const value = fIdx + 1;
    const tex = createPolyNumeralTexture(
      String(value),
      finish,
      value === sides,
      anisotropy,
      fontScale,
    );
    disposables.push(tex);

    // Compute in-face tangent frame so numeral sits flat & balanced
    const ref = Math.abs(normal.dot(upRef)) > 0.9 ? altRef : upRef;
    const tangent = new THREE.Vector3().crossVectors(ref, normal).normalize();
    const bitangent = new THREE.Vector3().crossVectors(normal, tangent).normalize();

    // Size decal safely inside face inradius
    let minEdgeDist = Infinity;
    for (let i = 0; i < face.length; i++) {
      const a = verts[face[i]];
      const b = verts[face[(i + 1) % face.length]];
      const ab = new THREE.Vector3().subVectors(b, a);
      const ac = new THREE.Vector3().subVectors(centroid, a);
      const dist = new THREE.Vector3().crossVectors(ab, ac).length() / ab.length();
      if (dist < minEdgeDist) minEdgeDist = dist;
    }
    const decalSize = minEdgeDist * 1.52;

    const planeGeo = new THREE.PlaneGeometry(decalSize, decalSize);
    disposables.push(planeGeo);

    const decalMat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.05,
      roughness: 0.7,
      metalness: finish.id === 'kuningan' ? 0.2 : 0.02,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    disposables.push(decalMat);

    const decal = new THREE.Mesh(planeGeo, decalMat);
    decal.position.copy(centroid).addScaledVector(normal, 0.004);
    const basis = new THREE.Matrix4().makeBasis(tangent, bitangent, normal);
    decal.quaternion.setFromRotationMatrix(basis);
    group.add(decal);
  }

  // Exact matching cannon-es ConvexPolyhedron
  const cannonVerts = verts.map((v) => new CANNON.Vec3(v.x, v.y, v.z));
  const shape = new CANNON.ConvexPolyhedron({
    vertices: cannonVerts,
    faces,
  });

  if (useD4ApexLabels) {
    return {
      group,
      shape,
      faces: faceInfos,
      isD4: true,
      apexes: verts.map((v, idx) => ({ value: d4VertexValues[idx], position: v.clone() })),
      disposables,
      bodyMaterials: [bodyMat],
    };
  }

  return {
    group,
    shape,
    faces: faceInfos,
    disposables,
    bodyMaterials: [bodyMat],
  };
}

/** Build any supported die (D4, D6, D8, D10, D12, D20). */
export function buildDie(
  sides: DiceSides,
  finish: DiceFinish,
  anisotropy: number,
): BuiltDieAsset {
  if (sides === 6) {
    return buildD6(finish, anisotropy);
  }

  if (sides === 4) {
    const verts = [
      new THREE.Vector3(1, 1, 1),
      new THREE.Vector3(-1, -1, 1),
      new THREE.Vector3(-1, 1, -1),
      new THREE.Vector3(1, -1, -1),
    ];
    const faces = [
      [0, 1, 2],
      [0, 2, 3],
      [0, 3, 1],
      [1, 3, 2],
    ];
    return buildPolyDie(verts, faces, 0.78, finish, anisotropy, 4, 0.4, true);
  }

  if (sides === 8) {
    const verts = [
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1),
    ];
    const faces = [
      [0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4],
      [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5],
    ];
    return buildPolyDie(verts, faces, 0.74, finish, anisotropy, 8, 0.56);
  }

  if (sides === 10) {
    // Classic pentagonal trapezohedron (10 mathematically coplanar kite faces)
    const verts: THREE.Vector3[] = [];
    const cos36 = Math.cos(Math.PI / 5);
    const poleY = 1.0;
    const ringH = (poleY * (1 - cos36)) / (1 + cos36);
    for (let i = 0; i < 10; i++) {
      const angle = (i * Math.PI) / 5;
      verts.push(new THREE.Vector3(Math.cos(angle), i % 2 === 0 ? ringH : -ringH, Math.sin(angle)));
    }
    const topPole = 10;
    const botPole = 11;
    verts.push(new THREE.Vector3(0, poleY, 0));
    verts.push(new THREE.Vector3(0, -poleY, 0));

    const faces: number[][] = [];
    for (let i = 0; i < 5; i++) {
      const a = i * 2;
      const b = (a + 1) % 10;
      const c = (a + 2) % 10;
      faces.push([topPole, c, b, a]);
    }
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 + 1) % 10;
      const b = (a + 1) % 10;
      const c = (a + 2) % 10;
      faces.push([botPole, a, b, c]);
    }
    return buildPolyDie(verts, faces, 0.72, finish, anisotropy, 10, 0.52);
  }

  if (sides === 12) {
    // Exact regular dodecahedron derived from icosahedron dual vertices
    const ico = new THREE.IcosahedronGeometry(1, 0);
    const pos = ico.attributes.position;
    const faceNormals: THREE.Vector3[] = [];
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      vA.fromBufferAttribute(pos, i);
      vB.fromBufferAttribute(pos, i + 1);
      vC.fromBufferAttribute(pos, i + 2);
      const n = new THREE.Vector3().add(vA).add(vB).add(vC).normalize();
      faceNormals.push(n);
    }

    // Collect unique icosahedron vertices (each corresponds to 1 pentagonal face)
    const uniqueVerts: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).normalize();
      if (!uniqueVerts.some((u) => u.distanceTo(v) < 0.01)) {
        uniqueVerts.push(v);
      }
    }
    ico.dispose();

    const dodecaFaces: number[][] = [];
    for (const axis of uniqueVerts) {
      // Find the 5 icosahedron faces closest to this vertex axis
      const scored = faceNormals
        .map((n, idx) => ({ idx, dot: n.dot(axis), n }))
        .sort((a, b) => b.dot - a.dot)
        .slice(0, 5);

      const ref = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const t = new THREE.Vector3().crossVectors(ref, axis).normalize();
      const b = new THREE.Vector3().crossVectors(axis, t).normalize();

      scored.sort((p, q) => {
        const angP = Math.atan2(p.n.dot(b), p.n.dot(t));
        const angQ = Math.atan2(q.n.dot(b), q.n.dot(t));
        return angP - angQ;
      });
      dodecaFaces.push(scored.map((s) => s.idx));
    }

    return buildPolyDie(faceNormals, dodecaFaces, 0.72, finish, anisotropy, 12, 0.56);
  }

  // D20 exact regular icosahedron
  const t = (1 + Math.sqrt(5)) / 2;
  const icoVerts = [
    new THREE.Vector3(-1, t, 0), new THREE.Vector3(1, t, 0),
    new THREE.Vector3(-1, -t, 0), new THREE.Vector3(1, -t, 0),
    new THREE.Vector3(0, -1, t), new THREE.Vector3(0, 1, t),
    new THREE.Vector3(0, -1, -t), new THREE.Vector3(0, 1, -t),
    new THREE.Vector3(t, 0, -1), new THREE.Vector3(t, 0, 1),
    new THREE.Vector3(-t, 0, -1), new THREE.Vector3(-t, 0, 1),
  ];
  const icoFaces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  return buildPolyDie(icoVerts, icoFaces, 0.74, finish, anisotropy, 20, 0.56);
}
