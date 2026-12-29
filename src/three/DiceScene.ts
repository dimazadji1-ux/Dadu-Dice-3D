import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  type CameraPresetId,
  type DiceFinish,
  type DiceFinishId,
  type DiceSides,
  getFinish,
  getTraySurface,
  type TraySurface,
  type TraySurfaceId,
} from '../types/dice';
import { buildDie, type BuiltDieAsset } from './diceGeometry';
import { buildThrowingHand, type BuiltHandRig } from './handBuilder';
import { buildDiceTray, type BuiltTray, TRAY_INNER_DEPTH, TRAY_INNER_WIDTH } from './trayBuilder';
import { DiceAudioEngine } from '../audio/diceAudio';

interface ActiveDie {
  asset: BuiltDieAsset;
  body: CANNON.Body;
  settledFrames: number;
}

export interface DiceSceneCallbacks {
  onRollStart: () => void;
  onRollComplete: (values: number[], total: number) => void;
  onContextLost: (lost: boolean) => void;
}

const CAMERA_PRESET_TARGETS: Record<CameraPresetId, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  isometric: {
    pos: new THREE.Vector3(0.4, 8.6, 8.8),
    target: new THREE.Vector3(0, 0.25, 0.2),
  },
  top: {
    pos: new THREE.Vector3(0, 12.2, 0.8),
    target: new THREE.Vector3(0, 0, 0.15),
  },
  closeup: {
    pos: new THREE.Vector3(2.8, 4.4, 5.2),
    target: new THREE.Vector3(0, 0.42, 0.1),
  },
};

// Reusable math temporaries to avoid per-frame allocations in the animation loop
const _vec3 = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class DiceScene {
  private container: HTMLElement;
  private callbacks: DiceSceneCallbacks;
  private audio: DiceAudioEngine;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private anisotropy: number;

  private world: CANNON.World;
  private diePhysMat: CANNON.Material;
  private floorPhysMat: CANNON.Material;
  private wallPhysMat: CANNON.Material;
  private floorContactMat: CANNON.ContactMaterial;
  private wallContactMat: CANNON.ContactMaterial;
  private diceContactMat: CANNON.ContactMaterial;

  private tray: BuiltTray;
  private hand: BuiltHandRig;
  private dice: ActiveDie[] = [];

  private currentSides: DiceSides;
  private currentCount: number;
  private currentFinish: DiceFinish;
  private currentTray: TraySurface;

  private cameraLocked = true;
  private isRolling = false;
  private diceReleased = true;
  private rollElapsed = 0;
  private nudgeCount = 0;

  private handAnim: {
    active: boolean;
    elapsed: number;
    angle: number;
    dirX: number;
    dirZ: number;
    startX: number;
    startZ: number;
    shakeX: number;
    shakeZ: number;
    releaseX: number;
    releaseZ: number;
  } = {
    active: false,
    elapsed: 0,
    angle: 0,
    dirX: 0,
    dirZ: 1,
    startX: 0,
    startZ: 0,
    shakeX: 0,
    shakeZ: 0,
    releaseX: 0,
    releaseZ: 0,
  };

  private cameraTransition: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private lastTickTime = 0;
  private disposed = false;

  private pointerDownPos = new THREE.Vector2();
  private pointerDownTime = 0;

  constructor(
    container: HTMLElement,
    initial: {
      sides: DiceSides;
      count: number;
      finishId: DiceFinishId;
      trayId: TraySurfaceId;
      cameraLocked?: boolean;
    },
    audio: DiceAudioEngine,
    callbacks: DiceSceneCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.audio = audio;
    this.isSoftwareGl = detectSoftwareGl();

    this.currentSides = initial.sides;
    this.currentCount = initial.count;
    this.currentFinish = getFinish(initial.finishId);
    this.currentTray = getTraySurface(initial.trayId);

    // Renderer setup (ACES Filmic + sRGB + software WebGL guard)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy() || 1);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    container.appendChild(this.renderer.domElement);

    // Scene & horizon-matched depth fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#14171A');
    this.scene.fog = new THREE.FogExp2('#14171A', 0.032);

    // Procedural RoomEnvironment studio reflections
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    this.camera.position.copy(CAMERA_PRESET_TARGETS.isometric.pos);

    this.cameraLocked = initial.cameraLocked ?? true;

    // OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(CAMERA_PRESET_TARGETS.isometric.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.enableRotate = !this.cameraLocked;
    this.controls.enableZoom = !this.cameraLocked;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 17.5;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.cameraTransition = null;
    });
    this.controls.addEventListener('change', () => {
      if (!this.isRolling) this.requestRender();
    });

    // Studio 3-point warm/cool lighting rig
    this.setupLighting();

    // Physics world (cannon-es) — lightweight solver tuned for small dice counts
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -24, 0),
    });
    this.world.broadphase = new CANNON.NaiveBroadphase();
    this.world.allowSleep = true;
    (this.world.solver as CANNON.GSSolver).iterations = 7;

    this.diePhysMat = new CANNON.Material('die');
    this.floorPhysMat = new CANNON.Material('floor');
    this.wallPhysMat = new CANNON.Material('wall');

    this.floorContactMat = new CANNON.ContactMaterial(this.diePhysMat, this.floorPhysMat, {
      friction: this.currentTray.friction,
      restitution: this.currentTray.restitution,
    });
    this.wallContactMat = new CANNON.ContactMaterial(this.diePhysMat, this.wallPhysMat, {
      friction: 0.35,
      restitution: 0.48,
    });
    this.diceContactMat = new CANNON.ContactMaterial(this.diePhysMat, this.diePhysMat, {
      friction: 0.32,
      restitution: 0.46,
    });
    this.world.addContactMaterial(this.floorContactMat);
    this.world.addContactMaterial(this.wallContactMat);
    this.world.addContactMaterial(this.diceContactMat);

    // Tray visual + static physics bodies
    this.tray = buildDiceTray(initial.trayId, this.floorPhysMat, this.wallPhysMat, this.anisotropy);
    this.scene.add(this.tray.group);
    this.world.addBody(this.tray.floorBody);
    this.tray.wallBodies.forEach((b) => this.world.addBody(b));

    // Articulated throwing hand rig
    this.hand = buildThrowingHand();
    this.scene.add(this.hand.root);

    // Spawn initial resting dice in a clean arrangement
    this.spawnDice(this.currentSides, this.currentCount, this.currentFinish, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event bindings
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.requestRender();
  }

  private setupLighting(): void {
    // Cool sky / warm table hemisphere fill
    const hemi = new THREE.HemisphereLight(0xdbe8ff, 0x3b2c20, 0.72);
    this.scene.add(hemi);

    // Warm key directional light with tight crisp shadows
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.55);
    keyLight.position.set(5.5, 11.5, 6.2);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    const d = 7.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    this.scene.add(keyLight);

    // Cool rim backlight separating dice silhouettes from dark walnut frame
    const rimLight = new THREE.DirectionalLight(0x9fc4f0, 1.05);
    rimLight.position.set(-6.5, 6.0, -7.2);
    this.scene.add(rimLight);

    // Lightweight soft fill replacing expensive RectAreaLight
    const fillLight = new THREE.DirectionalLight(0xfff4e2, 0.55);
    fillLight.position.set(-3.5, 5.2, 5.5);
    this.scene.add(fillLight);
  }

  private clearDice(): void {
    for (const d of this.dice) {
      this.scene.remove(d.asset.group);
      this.world.removeBody(d.body);
      d.asset.disposables.forEach((res) => res.dispose());
    }
    this.dice = [];
  }

  private spawnDice(
    sides: DiceSides,
    count: number,
    finish: DiceFinish,
    restFlat: boolean,
  ): void {
    this.clearDice();

    const spacing = 1.65;
    const cols = Math.min(count, 3);
    const rows = Math.ceil(count / 3);

    for (let i = 0; i < count; i++) {
      const asset = buildDie(sides, finish, this.anisotropy);
      const col = i % cols;
      const row = Math.floor(i / cols);
      const rowCount = row === rows - 1 ? count - row * cols : cols;

      const x = (col - (rowCount - 1) / 2) * spacing;
      const z = (row - (rows - 1) / 2) * spacing;
      const y = restFlat ? 0.56 : 3.2 + i * 0.35;

      const body = new CANNON.Body({
        mass: finish.soundProfile === 'metal' ? 2.4 : finish.soundProfile === 'stone' ? 1.8 : 1.25,
        material: this.diePhysMat,
        shape: asset.shape,
        linearDamping: 0.14,
        angularDamping: 0.16,
        sleepSpeedLimit: 0.22,
        sleepTimeLimit: 0.38,
      });

      body.position.set(x, y, z);

      if (restFlat) {
        // Neat slight yaw variety showing crisp readable faces on initial load
        if (sides === 6) {
          body.quaternion.setFromEuler(Math.PI, 0.25 + (i * 0.42 - 0.21), 0); // Shows 6 on top!
        } else {
          body.quaternion.setFromEuler(0.1, i * 0.85, 0.08);
        }
        body.sleep();
      } else {
        body.quaternion.setFromEuler(
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2,
        );
      }

      // Real collision listener driving velocity-scaled procedural sound
      body.addEventListener('collide', (ev: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
        if (!this.isRolling) return;
        const relVel = Math.abs(ev.contact.getImpactVelocityAlongNormal());
        if (relVel < 0.7) return;
        const intensity = Math.min(1, relVel / 14);
        const other = ev.body as CANNON.Body & { userData?: { kind?: string } };
        const kind = other.userData?.kind === 'tray'
          ? 'tray'
          : other.userData?.kind === 'wall'
            ? 'wall'
            : 'dice';
        this.audio.playImpact(intensity, kind, this.currentTray, this.currentFinish);
      });

      asset.group.position.set(body.position.x, body.position.y, body.position.z);
      asset.group.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);

      this.scene.add(asset.group);
      this.world.addBody(body);
      this.dice.push({ asset, body, settledFrames: 0 });
    }

    this.requestRender();
  }

  public setConfig(sides: DiceSides, count: number, finishId: DiceFinishId): void {
    const finish = getFinish(finishId);
    const changed =
      sides !== this.currentSides ||
      count !== this.currentCount ||
      finish.id !== this.currentFinish.id;
    if (!changed) return;

    this.currentSides = sides;
    this.currentCount = count;
    this.currentFinish = finish;
    this.isRolling = false;
    this.diceReleased = true;
    this.handAnim.active = false;
    this.hand.setOpacity(0);
    this.spawnDice(sides, count, finish, true);
  }

  public setTraySurface(trayId: TraySurfaceId): void {
    const surface = getTraySurface(trayId);
    if (surface.id === this.currentTray.id) return;
    this.currentTray = surface;
    this.floorContactMat.friction = surface.friction;
    this.floorContactMat.restitution = surface.restitution;
    this.tray.setSurface(trayId);
    this.requestRender();
  }

  public setCameraLocked(locked: boolean): void {
    this.cameraLocked = locked;
    this.controls.enableRotate = !locked;
    this.controls.enableZoom = !locked;
  }

  public setCameraPreset(preset: CameraPresetId): void {
    const target = CAMERA_PRESET_TARGETS[preset];
    this.cameraTransition = {
      pos: target.pos.clone(),
      target: target.target.clone(),
    };
    this.ensureLoopActive();
  }

  /** Launches the articulated hand animation, then releases dice with randomized physics. */
  public roll(): void {
    this.audio.unlock();
    this.isRolling = true;
    this.diceReleased = false;
    this.rollElapsed = 0;
    this.nudgeCount = 0;
    this.callbacks.onRollStart();

    // Hide dice inside the cupped palm until the release snap frame
    for (const d of this.dice) {
      d.asset.group.visible = false;
      d.body.sleep();
      d.settledFrames = 0;
    }

    // Choose a natural side-front throw direction so the hand reads clearly on screen
    const sidePick = Math.random() < 0.5 ? 1 : -1;
    const baseAngle = sidePick > 0 ? Math.PI * 0.14 : Math.PI * 0.86;
    const sideAngle = baseAngle + (Math.random() - 0.5) * 0.42;

    const dirX = -Math.cos(sideAngle);
    const dirZ = -Math.sin(sideAngle);

    this.handAnim = {
      active: true,
      elapsed: 0,
      angle: Math.atan2(dirX, dirZ),
      dirX,
      dirZ,
      startX: -dirX * (TRAY_INNER_WIDTH * 0.78),
      startZ: -dirZ * (TRAY_INNER_DEPTH * 0.86),
      shakeX: -dirX * (TRAY_INNER_WIDTH * 0.48),
      shakeZ: -dirZ * (TRAY_INNER_DEPTH * 0.52),
      releaseX: -dirX * (TRAY_INNER_WIDTH * 0.24),
      releaseZ: -dirZ * (TRAY_INNER_DEPTH * 0.22),
    };

    this.hand.root.rotation.set(0, this.handAnim.angle, 0);
    this.hand.root.position.set(this.handAnim.startX, 3.3, this.handAnim.startZ);
    this.hand.setCup(0.95);
    this.hand.setWristPitch(0.18, 0);
    this.hand.setOpacity(0.1);

    this.audio.playThrowShake(this.currentCount, this.currentFinish);
    this.ensureLoopActive();
  }

  private releaseDiceFromHand(): void {
    this.diceReleased = true;
    this.hand.releasePoint.getWorldPosition(_vec3);
    const baseX = THREE.MathUtils.clamp(_vec3.x, -TRAY_INNER_WIDTH * 0.36, TRAY_INNER_WIDTH * 0.36);
    const baseZ = THREE.MathUtils.clamp(_vec3.z, -TRAY_INNER_DEPTH * 0.34, TRAY_INNER_DEPTH * 0.34);
    const baseY = Math.max(2.35, _vec3.y);

    const { dirX, dirZ } = this.handAnim;

    this.dice.forEach((d, idx) => {
      const b = d.body;
      d.asset.group.visible = true;
      b.wakeUp();
      d.settledFrames = 0;

      const angleOffset = (idx / Math.max(1, this.dice.length)) * Math.PI * 2 + Math.random() * 0.4;
      const spread = this.dice.length > 1 ? 0.72 : 0;
      const px = THREE.MathUtils.clamp(baseX + Math.cos(angleOffset) * spread, -TRAY_INNER_WIDTH * 0.39, TRAY_INNER_WIDTH * 0.39);
      const pz = THREE.MathUtils.clamp(baseZ + Math.sin(angleOffset) * spread, -TRAY_INNER_DEPTH * 0.36, TRAY_INNER_DEPTH * 0.36);
      const py = baseY + idx * 0.24 + Math.random() * 0.35;

      b.position.set(px, py, pz);
      b.quaternion.setFromEuler(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
      );

      // Sync visual mesh right away on release frame
      d.asset.group.position.set(b.position.x, b.position.y, b.position.z);
      d.asset.group.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);

      // Forward toss momentum from palm + natural dispersion
      const speed = 5.4 + Math.random() * 3.9;
      b.velocity.set(
        dirX * speed + (Math.random() - 0.5) * 3.4,
        1.6 + Math.random() * 1.9,
        dirZ * speed + (Math.random() - 0.5) * 3.4,
      );

      // Randomized tumble angular velocity
      b.angularVelocity.set(
        (Math.random() - 0.5) * 28,
        (Math.random() - 0.5) * 28,
        (Math.random() - 0.5) * 28,
      );
    });
  }

  private readDieValue(die: ActiveDie): { value: number; alignment: number } {
    const { asset, body } = die;
    _quat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);

    if (asset.isD4 && asset.apexes) {
      let bestVal = 1;
      let highestY = -Infinity;
      for (const apex of asset.apexes) {
        _vec3.copy(apex.position).applyQuaternion(_quat);
        if (_vec3.y > highestY) {
          highestY = _vec3.y;
          bestVal = apex.value;
        }
      }
      // Estimate alignment by checking how straight up the apex points
      const normY = highestY / Math.max(0.01, asset.apexes[0].position.length());
      return { value: bestVal, alignment: normY };
    }

    let bestVal = 1;
    let bestDot = -Infinity;
    for (const face of asset.faces) {
      _vec3.copy(face.normal).applyQuaternion(_quat);
      const dot = _vec3.dot(_worldUp);
      if (dot > bestDot) {
        bestDot = dot;
        bestVal = face.value;
      }
    }
    return { value: bestVal, alignment: bestDot };
  }

  public getCurrentValues(): number[] {
    return this.dice.map((d) => this.readDieValue(d).value);
  }

  private ensureLoopActive(): void {
    if (this.frameId !== 0 || this.disposed) return;
    this.lastTickTime = performance.now();
    this.tick();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  /** Coalesced single-frame renderer for static / on-demand scenes. */
  private requestRender(): void {
    if (this.disposed || this.isRolling || this.cameraTransition) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      this.frameId = 0;
      if (this.disposed) return;
      this.renderDirty = false;
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty) this.requestRender();
      };
      if (this.isSoftwareGl) this.afterDraw(done);
      else done();
    });
  }

  private tick = (): void => {
    this.frameId = 0;
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTickTime) / 1000));
    this.lastTickTime = now;

    let stillActive = false;

    // Smooth camera preset transition (exponential damping)
    if (this.cameraTransition) {
      stillActive = true;
      const lambda = 7.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.cameraTransition.pos.x, lambda, rawDt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.cameraTransition.pos.y, lambda, rawDt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.cameraTransition.pos.z, lambda, rawDt);

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.cameraTransition.target.x, lambda, rawDt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.cameraTransition.target.y, lambda, rawDt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.cameraTransition.target.z, lambda, rawDt);

      if (
        this.camera.position.distanceTo(this.cameraTransition.pos) < 0.04 &&
        this.controls.target.distanceTo(this.cameraTransition.target) < 0.03
      ) {
        this.camera.position.copy(this.cameraTransition.pos);
        this.controls.target.copy(this.cameraTransition.target);
        this.cameraTransition = null;
      }
    }

    // Articulated throwing hand choreography
    if (this.handAnim.active) {
      stillActive = true;
      this.handAnim.elapsed += rawDt;
      const t = this.handAnim.elapsed;
      const ha = this.handAnim;

      if (t < 0.14) {
        // Phase 1: Slide hand in smoothly from edge of tray
        const p = 1 - Math.pow(1 - t / 0.14, 3);
        this.hand.root.position.set(
          THREE.MathUtils.lerp(ha.startX, ha.shakeX, p),
          THREE.MathUtils.lerp(3.2, 3.05, p),
          THREE.MathUtils.lerp(ha.startZ, ha.shakeZ, p),
        );
        this.hand.setCup(0.95);
        this.hand.setWristPitch(0.18, 0);
        this.hand.setOpacity(p);
      } else if (t < 0.36) {
        // Phase 2: Quick double shake above tray rim
        const local = (t - 0.14) / 0.22;
        const shakeWave = Math.sin(local * Math.PI * 4);
        this.hand.root.position.set(
          ha.shakeX + ha.dirX * shakeWave * 0.14,
          3.05 + Math.abs(shakeWave) * 0.26,
          ha.shakeZ + ha.dirZ * shakeWave * 0.14,
        );
        this.hand.setCup(0.95);
        this.hand.setWristPitch(0.2 + shakeWave * 0.22, shakeWave * 0.08);
        this.hand.setOpacity(1);
      } else if (t < 0.46) {
        // Phase 3: Forward snap and fingers fling wide open
        const local = (t - 0.36) / 0.1;
        const ease = 1 - Math.pow(1 - local, 2);
        this.hand.root.position.set(
          THREE.MathUtils.lerp(ha.shakeX, ha.releaseX, ease),
          THREE.MathUtils.lerp(3.1, 2.75, ease),
          THREE.MathUtils.lerp(ha.shakeZ, ha.releaseZ, ease),
        );
        this.hand.setCup(THREE.MathUtils.lerp(0.95, 0.04, ease));
        this.hand.setWristPitch(THREE.MathUtils.lerp(0.2, -0.34, ease), 0);
        this.hand.setOpacity(1);

        if (!this.diceReleased && t >= 0.4) {
          this.releaseDiceFromHand();
        }
      } else if (t < 0.86) {
        // Ensure dice released even on a large dt spike
        if (!this.diceReleased) {
          this.releaseDiceFromHand();
        }
        // Phase 4: Graceful follow-through and retract out of view
        const local = (t - 0.46) / 0.4;
        const ease = local * local;
        this.hand.root.position.set(
          THREE.MathUtils.lerp(ha.releaseX, ha.startX, ease),
          THREE.MathUtils.lerp(2.75, 3.65, ease),
          THREE.MathUtils.lerp(ha.releaseZ, ha.startZ, ease),
        );
        this.hand.setCup(THREE.MathUtils.lerp(0.04, 0.28, local));
        this.hand.setWristPitch(THREE.MathUtils.lerp(-0.34, 0.05, local), 0);
        this.hand.setOpacity(1 - ease);
      } else {
        if (!this.diceReleased) {
          this.releaseDiceFromHand();
        }
        this.handAnim.active = false;
        this.hand.setOpacity(0);
      }
    }

    // Physics stepping while rolling (after dice are released from the hand)
    if (this.isRolling && this.diceReleased) {
      stillActive = true;
      this.rollElapsed += rawDt;
      const fixedStep = 1 / 60;
      const maxSubSteps = 3;
      this.world.step(fixedStep, rawDt, maxSubSteps);

      let allSettled = true;
      let anyCocked = false;

      for (const d of this.dice) {
        const b = d.body;
        // Safety keep-inside-tray check (prevents rare tunneling edge cases)
        const maxX = TRAY_INNER_WIDTH * 0.48;
        const maxZ = TRAY_INNER_DEPTH * 0.48;
        if (Math.abs(b.position.x) > maxX || Math.abs(b.position.z) > maxZ || b.position.y < -0.5) {
          b.position.x = THREE.MathUtils.clamp(b.position.x, -maxX * 0.8, maxX * 0.8);
          b.position.z = THREE.MathUtils.clamp(b.position.z, -maxZ * 0.8, maxZ * 0.8);
          if (b.position.y < 0.3) b.position.y = 1.2;
          b.velocity.scale(0.4, b.velocity);
        }

        // Sync Three.js mesh to physics body
        d.asset.group.position.set(b.position.x, b.position.y, b.position.z);
        d.asset.group.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);

        const speed = b.velocity.length();
        const angSpeed = b.angularVelocity.length();
        const resting = (b.sleepState === CANNON.Body.SLEEPING) || (speed < 0.14 && angSpeed < 0.18 && b.position.y < 1.1);

        if (resting) {
          d.settledFrames += 1;
          const reading = this.readDieValue(d);
          // Detect cocked die resting against another die or wall edge
          const minFlatDot = d.asset.isD4 ? 0.9 : this.currentSides === 20 ? 0.86 : 0.91;
          if (reading.alignment < minFlatDot && d.settledFrames > 14 && this.nudgeCount < 4) {
            anyCocked = true;
            allSettled = false;
            b.wakeUp();
            b.velocity.set((Math.random() - 0.5) * 1.4, 2.2, (Math.random() - 0.5) * 1.4);
            b.angularVelocity.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 5);
            d.settledFrames = 0;
          }
        } else {
          d.settledFrames = 0;
          allSettled = false;
        }
      }

      if (anyCocked) {
        this.nudgeCount += 1;
      }

      // Finish roll when settled cleanly or safety timeout hit
      const settledThreshold = this.isSoftwareGl ? 6 : 16;
      const doneWaiting = allSettled && this.dice.every((d) => d.settledFrames >= settledThreshold);
      if (doneWaiting || this.rollElapsed > 5.5) {
        this.isRolling = false;
        const values = this.dice.map((d) => this.readDieValue(d).value);
        const total = values.reduce((a, b) => a + b, 0);
        const isMaxRoll = values.length > 0 && values.every((v) => v === this.currentSides);
        this.audio.playSettleChime(isMaxRoll);
        this.callbacks.onRollComplete(values, total);
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    if (stillActive) {
      if (this.isSoftwareGl) {
        this.afterDraw(this.tick);
      } else {
        this.frameId = requestAnimationFrame(this.tick);
      }
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos.set(e.clientX, e.clientY);
    this.pointerDownTime = performance.now();
  };

  private handlePointerUp = (e: PointerEvent): void => {
    // When camera is locked, any tap (even slight kid swipe) rolls smoothly; when unlocked, only clean taps roll
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    const dt = performance.now() - this.pointerDownTime;
    const maxDist = this.cameraLocked ? 36 : 6;
    const maxDt = this.cameraLocked ? 450 : 280;
    if (dist < maxDist && dt < maxDt) {
      this.roll();
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.requestRender();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost(false);
    this.requestRender();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.clearDice();
    this.hand.dispose();
    this.tray.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
