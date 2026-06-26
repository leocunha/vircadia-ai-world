<template>
  <span style="display:none" data-ai-foundations-controller />
  <!-- Scene-transition fade overlay -->
  <div
    v-if="fadeVisible"
    :style="{
      position: 'fixed', inset: '0', background: '#000',
      opacity: fadeOpacity, transition: 'opacity 0.35s ease',
      zIndex: 9999, pointerEvents: 'none',
    }"
  />
  <!-- Loading indicator — shown while large GLBs download (sits under fade overlay) -->
  <div
    v-if="isLoadingStation"
    :style="{
      position: 'fixed', inset: '0', background: '#000',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      zIndex: 9998, pointerEvents: 'none',
      fontFamily: 'monospace',
    }"
  >
    <div :style="{ color: '#5cf', fontSize: '1.5rem', marginBottom: '0.6rem' }">
      Entering {{ loadingStationName }}…
    </div>
    <div :style="{ color: '#336', fontSize: '0.85rem' }">Loading scene assets</div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, onUnmounted, watch } from "vue";
import type { TransformNode, Scene, AbstractMesh } from "@babylonjs/core";
import {
  MeshBuilder, StandardMaterial, Color3, Color4, Vector3,
  DynamicTexture, Mesh, GlowLayer, HemisphericLight,
  ImportMeshAsync,
} from "@babylonjs/core";
import { GridMaterial } from "@babylonjs/materials";
import "@babylonjs/loaders/glTF";
import "@babylonjs/loaders/SPLAT";
import type { VircadiaWorldInstance } from "@/components/VircadiaWorldProvider.vue";
import { MegaPanel } from "./mega-panel";
import { StageEngine } from "./stage-engine";
import type { StageDef } from "./stage-engine";
import { buildTrial1Stages } from "./trial1";
import { TouchManager } from "./touch-manager";
import { spawnMuseum } from "./ai-museum";

// ---------- Types ----------
interface Vec3 { x: number; y: number; z: number }
interface ChallengeXapi {
  objectId: string; objectName: string;
  verbOnEnter: string; verbOnComplete: string;
}
interface ChallengePayload {
  challengeId: string; topic: string; difficulty: number;
  prerequisites: string[];
  interaction: { radius: number; promptOnEnter?: boolean };
  xapi: ChallengeXapi;
}
interface Station { entityName: string; position: Vec3; challenge: ChallengePayload; }
interface LearnerIdentity {
  id: string; name?: string; mbox?: string;
  account?: { homePage: string; name: string };
}
interface LrsConfig { endpoint: string; auth: string; }
interface CompletionResult {
  success?: boolean; score?: number; raw?: number;
  min?: number; max?: number; durationSeconds?: number;
}

const props = withDefaults(
  defineProps<{
    vircadiaWorld: VircadiaWorldInstance;
    avatarNode?: TransformNode | null;
    scene?: Scene | null;
    learner?: LearnerIdentity | null;
    lrs?: LrsConfig | null;
    pollIntervalMs?: number;
    challengeMetadataKey?: string;
    reloadIntervalMs?: number;
  }>(),
  { avatarNode: null, scene: null, learner: null, lrs: null,
    pollIntervalMs: 400, challengeMetadataKey: "app.challenge", reloadIntervalMs: 0 },
);

const emit = defineEmits<{
  (e: "challenge-enter", payload: ChallengePayload & { entityName: string }): void;
  (e: "challenge-locked", payload: { challengeId: string; missing: string[] }): void;
  (e: "challenge-complete", payload: { challengeId: string; result: CompletionResult }): void;
  (e: "statement-sent", statement: Record<string, unknown>): void;
  (e: "error", message: string): void;
}>();

const stations = ref<Station[]>([]);
const completed = reactive(new Set<string>());
const insideNow = reactive(new Set<string>());
const activeChallengeId = ref<string | null>(null);
let pollTimer: number | null = null;
let reloadTimer: number | null = null;

// World meshes: env + markers; disposed together on unmount
const worldMeshes: Mesh[] = [];
// Arena GLB meshes only (subset of worldMeshes) — hidden/collision-disabled on transport
const arenaGLBMeshes: Mesh[] = [];
// Station scene meshes — disposed on return transport
const stationSceneMeshes: Mesh[] = [];
// Station scene lights — disposed on return transport
const stationLights: HemisphericLight[] = [];

// MegaPanels — one 80" challenge display per workstation
const megaPanels: MegaPanel[] = [];
const megaPanelByBase = new Map<string, MegaPanel>();
let trial1Engine: StageEngine | null = null;

// Avatar "touch" interaction (museum artifacts + future challenge props)
let touchMgr: TouchManager | null = null;

let glowLayer: GlowLayer | null = null;
let collisionGroundMesh: Mesh | null = null; // always kept enabled

// ---------- Scene transport state ----------
type SceneMode = 'arena' | 'station';
const sceneMode = ref<SceneMode>('arena');
let stationReturnPos: Vector3 | null = null;   // arena position to return to
let returnPortalMesh: Mesh | null = null;       // the RETURN pillar in the station
let isTransporting = false;                     // debounce flag

// ---------- Fade / loading overlay state ----------
const fadeVisible        = ref(false);
const fadeOpacity        = ref(0);
const isLoadingStation   = ref(false);
const loadingStationName = ref('');

// Current station spawn (for OOB guardian inside station scenes)
let currentStationSpawn: Vector3 | null = null;

async function doFadeOut(): Promise<void> {
  fadeVisible.value = true;
  fadeOpacity.value = 0;
  await new Promise<void>(r => requestAnimationFrame(() => { r(); }));
  await new Promise<void>(r => setTimeout(r, 16)); // ensure paint
  fadeOpacity.value = 1;
  await new Promise<void>(r => setTimeout(r, 380));
}
async function doFadeIn(): Promise<void> {
  fadeOpacity.value = 0;
  await new Promise<void>(r => setTimeout(r, 380));
  fadeVisible.value = false;
}

// ---------- Blob URL tracking (revoke on unmount) ----------
const blobUrls: string[] = [];

// ---------- Asset fetch → blob URL helper ----------
async function fetchBlobUrl(key: string): Promise<string> {
  const response = await props.vircadiaWorld.client.restAsset.assetGetByKey({ key });
  if (!response.ok) throw new Error(`Asset fetch HTTP ${response.status} for key "${key}"`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  blobUrls.push(url);
  return url;
}

// ---------- Difficulty colours ----------
function difficultyColor(d: number): Color3 {
  if (d <= 1) return new Color3(0.2, 0.9,  0.4);   // green  Ch1
  if (d <= 2) return new Color3(0.9, 0.85, 0.1);   // yellow Ch2-3
  if (d <= 3) return new Color3(0.95, 0.5, 0.1);   // orange Ch4-5
  return       new Color3(0.9,  0.2,  0.3);         // red    Ch6-7
}

// ---------- Procedural fallback sky + ground ----------
function spawnProceduralEnv(scene: Scene): void {
  scene.clearColor = new Color4(0.02, 0.02, 0.08, 1.0);

  const ambient = new HemisphericLight("aifound-ambient", new Vector3(0, 1, 0), scene);
  ambient.intensity   = 0.5;
  ambient.diffuse     = new Color3(0.55, 0.75, 1.0);
  ambient.groundColor = new Color3(0.05, 0.3,  0.35);
  ambient.specular    = new Color3(0,    0,    0);

  const ground = MeshBuilder.CreateGround(
    "aifound-ground", { width: 300, height: 300, subdivisions: 2 }, scene,
  );
  const gridMat = new GridMaterial("aifound-grid", scene);
  gridMat.majorUnitFrequency  = 10;
  gridMat.minorUnitVisibility = 0.25;
  gridMat.gridRatio            = 1;
  gridMat.backFaceCulling      = false;
  gridMat.mainColor            = new Color3(0.02, 0.02, 0.08);
  gridMat.lineColor            = new Color3(0.05, 0.8, 0.8);
  gridMat.opacity              = 1.0;
  ground.material = gridMat;
  worldMeshes.push(ground);

  const skybox    = MeshBuilder.CreateBox("aifound-skybox", { size: 900 }, scene);
  const skyboxMat = new StandardMaterial("aifound-skybox-mat", scene);
  skyboxMat.backFaceCulling = false;
  skyboxMat.disableLighting = true;
  skyboxMat.diffuseColor    = new Color3(0, 0, 0);

  const starTex = new DynamicTexture("aifound-stars", { width: 1024, height: 1024 }, scene);
  const ctx = starTex.getContext() as CanvasRenderingContext2D;
  const grad = ctx.createRadialGradient(512, 512, 50, 512, 512, 720);
  grad.addColorStop(0, "#050518"); grad.addColorStop(0.5, "#030312"); grad.addColorStop(1, "#010108");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);
  const rng = (n: number) => (Math.sin(n * 127.1 + 311.7) * 43758.5453) % 1;
  for (let i = 0; i < 700; i++) {
    const x = Math.abs(rng(i*3.1)*1024), y = Math.abs(rng(i*7.3)*1024);
    const r = Math.abs(rng(i*13.7))*1.4+0.2, br = Math.abs(rng(i*19.1))*0.7+0.3;
    const v = Math.round(180 + br*75);
    ctx.fillStyle = `rgba(${v},${v},${Math.min(255,v+20)},${br})`;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.abs(rng(i*41.3+5)*1024), y = Math.abs(rng(i*53.7+5)*1024);
    const br = Math.abs(rng(i*67.1+5))*0.7+0.3;
    ctx.fillStyle = `rgba(80,210,210,${br})`;
    ctx.beginPath(); ctx.arc(x,y,Math.abs(rng(i*71))*0.8+0.3,0,Math.PI*2); ctx.fill();
  }
  const nebula = ctx.createRadialGradient(300,400,10,300,400,250);
  nebula.addColorStop(0,"rgba(60,30,120,0.18)"); nebula.addColorStop(0.5,"rgba(30,15,80,0.08)"); nebula.addColorStop(1,"rgba(0,0,0,0)");
  ctx.fillStyle = nebula; ctx.fillRect(0,0,1024,1024);
  starTex.update();
  skyboxMat.emissiveTexture = starTex;
  skybox.material = skyboxMat;
  skybox.infiniteDistance = true;
  worldMeshes.push(skybox);
  console.info("[AIFoundationsController] Procedural environment spawned");
}

// ---------- Invisible collision ground (always present so avatar can stand) ----------
function spawnCollisionGround(scene: Scene): void {
  const g = MeshBuilder.CreateGround(
    "aifound-collision-ground", { width: 1000, height: 1000 }, scene,
  );
  g.position.y      = 0;
  g.isVisible       = false;   // purely for collision — visuals come from GLB
  g.checkCollisions = true;
  collisionGroundMesh = g;
  worldMeshes.push(g);
}

// ---------- Auto-floor GLB loader ----------
// Protocol (per vircadia-scene playbook):
//   1. Load at scale=1; measure raw GEOMETRY bounds (getBoundingInfo, not absolutePosition)
//   2. rawSpan > 100 → cm model → autoScale=0.01; else metres → autoScale=1.0
//   3. finalScale = autoScale × scaleMult (from STATION_CONFIG)
//   4. Auto-floor: shift root so lowest geometry vertex reaches world Y=0
//   5. Spawn = bbox centre XZ, floor + 1.8 m Y  (or explicit spawnOffset from config)
// Returns the avatar spawn position.
async function loadGLBAutoFloor(
  key: string, scene: Scene, meshList: Mesh[],
  scaleMult = 1.0, spawnOffset: Vector3 | null = null,
): Promise<Vector3> {
  const url = await fetchBlobUrl(key);
  const result = await ImportMeshAsync(url, scene, { pluginExtension: ".glb" });

  // Find root node: TransformNode first (Sketchfab/Blender), fall back to root Mesh
  const rootTN   = result.transformNodes.find(n => !n.parent) ?? null;
  const rootMesh = result.meshes.find(m => !m.parent)         ?? null;
  const rootNode = (rootTN ?? rootMesh) as (TransformNode | Mesh | null);
  const nonRootMeshes = result.meshes.filter(m => m !== rootMesh);

  // ── Step 1: measure raw GEOMETRY bounding boxes at scale=1 ──────────────────
  // IMPORTANT: use getBoundingInfo().boundingBox, NOT absolutePosition.
  // absolutePosition is just the mesh pivot/origin — for complex buildings it's
  // meaningless. boundingBox.minimumWorld / maximumWorld gives actual vertex extents.
  // refreshBoundingInfo() is required: Babylon doesn't update world-space bbox
  // automatically after computeWorldMatrix — it stays stale until explicitly refreshed.
  if (rootNode) { rootNode.scaling.set(1, 1, 1); rootNode.position.set(0, 0, 0); }
  result.meshes.forEach(m => { m.computeWorldMatrix(true); (m as Mesh).refreshBoundingInfo?.(); });

  let rawMinX = Infinity, rawMaxX = -Infinity;
  let rawMinY = Infinity, rawMaxY = -Infinity;
  nonRootMeshes.forEach(m => {
    const bb = m.getBoundingInfo().boundingBox;
    if (bb.minimumWorld.x < rawMinX) rawMinX = bb.minimumWorld.x;
    if (bb.maximumWorld.x > rawMaxX) rawMaxX = bb.maximumWorld.x;
    if (bb.minimumWorld.y < rawMinY) rawMinY = bb.minimumWorld.y;
    if (bb.maximumWorld.y > rawMaxY) rawMaxY = bb.maximumWorld.y;
  });
  const rawSpanY   = isFinite(rawMaxY - rawMinY) ? rawMaxY - rawMinY : 0;
  const rawSpanX   = isFinite(rawMaxX - rawMinX) ? rawMaxX - rawMinX : 0;
  const rawMaxSpan = Math.max(rawSpanY, rawSpanX);

  // >100 units at scale=1 → cm model → apply 0.01 to convert to metres
  const autoScale  = rawMaxSpan > 100 ? 0.01 : 1.0;
  const finalScale = autoScale * scaleMult;

  // ── Step 2: apply final scale ────────────────────────────────────────────────
  if (rootNode) rootNode.scaling.set(finalScale, finalScale, finalScale);
  result.meshes.forEach(m => { m.computeWorldMatrix(true); (m as Mesh).refreshBoundingInfo?.(); });

  // ── Step 3: auto-floor — find lowest geometry vertex, shift to Y=0 ──────────
  let floorY = Infinity;
  nonRootMeshes.forEach(m => {
    const minW = m.getBoundingInfo().boundingBox.minimumWorld.y;
    if (minW < floorY) floorY = minW;
  });
  if (!isFinite(floorY)) floorY = 0;
  if (rootNode && Math.abs(floorY) > 0.01) {
    rootNode.position.y = -floorY;
    result.meshes.forEach(m => { m.computeWorldMatrix(true); (m as Mesh).refreshBoundingInfo?.(); });
  }

  // ── Step 4: compute post-floor geometry bounds ───────────────────────────────
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  nonRootMeshes.forEach(m => {
    const bb = m.getBoundingInfo().boundingBox;
    if (bb.minimumWorld.x < minX) minX = bb.minimumWorld.x;
    if (bb.maximumWorld.x > maxX) maxX = bb.maximumWorld.x;
    if (bb.minimumWorld.y < minY) minY = bb.minimumWorld.y;
    if (bb.maximumWorld.y > maxY) maxY = bb.maximumWorld.y;
    if (bb.minimumWorld.z < minZ) minZ = bb.minimumWorld.z;
    if (bb.maximumWorld.z > maxZ) maxZ = bb.maximumWorld.z;
  });
  // Fallback for degenerate models
  if (!isFinite(minX)) { minX = -5; maxX = 5; }
  if (!isFinite(minY)) { minY =  0; maxY = 4; }
  if (!isFinite(minZ)) { minZ = -5; maxZ = 5; }

  const roomH = maxY - minY, roomW = maxX - minX, roomD = maxZ - minZ;
  console.info(
    `[GLB AutoFloor] "${key}"` +
    ` rawSpan=${rawMaxSpan.toFixed(1)} → autoScale=${autoScale} ×${scaleMult} = ${finalScale}` +
    ` | floorShift=${(-floorY).toFixed(2)}m` +
    ` | bounds X:[${minX.toFixed(1)},${maxX.toFixed(1)}] Y:[${minY.toFixed(1)},${maxY.toFixed(1)}] Z:[${minZ.toFixed(1)},${maxZ.toFixed(1)}]` +
    ` | room ${roomW.toFixed(1)}m W × ${roomH.toFixed(1)}m H × ${roomD.toFixed(1)}m D` +
    ` | meshes=${result.meshes.length}`,
  );

  // ── Step 5: enable collision on all loaded meshes ────────────────────────────
  result.meshes.forEach(m => {
    m.checkCollisions = true;
    meshList.push(m as unknown as Mesh);
  });

  // ── Step 6: avatar spawn position ────────────────────────────────────────────
  // If STATION_CONFIG provides an explicit override, use it (one-time calibration).
  if (spawnOffset) {
    console.info(`[GLB AutoFloor] "${key}" using spawnOffset override (${spawnOffset.x.toFixed(1)},${spawnOffset.y.toFixed(1)},${spawnOffset.z.toFixed(1)})`);
    return spawnOffset.clone();
  }
  // Default: full bounding-box centre XZ, floor level + 1.8 m (avatar standing height)
  const spawnX = (minX + maxX) / 2;
  const spawnZ = (minZ + maxZ) / 2;
  const spawnY = minY + 1.8;
  console.info(`[GLB AutoFloor] "${key}" auto-spawn=(${spawnX.toFixed(1)},${spawnY.toFixed(1)},${spawnZ.toFixed(1)})`);
  return new Vector3(spawnX, spawnY, spawnZ);
}

// ---------- Environment loader ----------
async function loadEnvironment(scene: Scene): Promise<void> {
  // Invisible flat collision ground — avatar always has something to stand on
  spawnCollisionGround(scene);

  // Ambient light — always needed; PBR materials render black without it
  scene.clearColor = new Color4(0.02, 0.02, 0.08, 1.0);
  const ambient = new HemisphericLight("aifound-ambient", new Vector3(0, 1, 0), scene);
  ambient.intensity   = 0.8;
  ambient.diffuse     = new Color3(0.9, 0.95, 1.0);
  ambient.groundColor = new Color3(0.1, 0.1, 0.15);
  ambient.specular    = new Color3(0.1, 0.1, 0.1);

  // ── Opening world: set lighting palette per world choice ──
  if (OPENING_WORLD === 'egypt') {
    // Warm Egyptian desert sky
    scene.clearColor = new Color4(0.53, 0.73, 0.87, 1.0);   // daytime sky blue
    ambient.intensity   = 1.2;
    ambient.diffuse     = new Color3(1.0, 0.92, 0.72);       // warm sunlight
    ambient.groundColor = new Color3(0.45, 0.35, 0.18);      // sandy ground bounce
    ambient.specular    = new Color3(0.3, 0.25, 0.15);
  }

  // Visual + collision: GLB environment (Y-up, textures embedded, checkCollisions on all meshes)
  try {
    if (OPENING_WORLD === 'egypt') {
      // ── Egyptian Temple Complex (marble.ai, ~metres scale) ──
      // 148 MB — loading indicator is already visible before this await
      const url = await fetchBlobUrl("aifound.world.egypt.glb");
      const result = await ImportMeshAsync(url, scene, { pluginExtension: ".glb" });
      console.info(`[GLB Egypt] meshes=${result.meshes.length} transformNodes=${result.transformNodes.length}`);

      // Auto-floor: measure raw span to detect cm vs metre origin
      result.meshes.forEach(m => m.computeWorldMatrix(true));
      const rawSpan = Math.max(...result.meshes.map(m => {
        const b = m.getBoundingInfo().boundingBox;
        return Math.max(
          Math.abs(b.maximumWorld.x - b.minimumWorld.x),
          Math.abs(b.maximumWorld.y - b.minimumWorld.y),
        );
      }));
      const autoScale = 1.0;   // marble.ai exports in metres — never cm-correct this model
      const scaleMult = 1.0;   // calibrate after first load: see console "[GLB Egypt AutoFloor]"
      const finalScale = autoScale * scaleMult;

      // Apply scale then auto-floor (bring lowest vertex to Y=0)
      const roots = result.transformNodes.filter(n => !n.parent);
      const rootMeshes = roots.length > 0 ? [] : result.meshes.filter(m => !m.parent);
      roots.forEach(n => { n.scaling.set(finalScale, finalScale, finalScale); });
      rootMeshes.forEach(m => { m.scaling.set(finalScale, finalScale, finalScale); });
      result.meshes.forEach(m => m.computeWorldMatrix(true));

      const minY = result.meshes.reduce((acc, m) =>
        Math.min(acc, m.getBoundingInfo().boundingBox.minimumWorld.y), Infinity);
      const maxY = result.meshes.reduce((acc, m) =>
        Math.max(acc, m.getBoundingInfo().boundingBox.maximumWorld.y), -Infinity);
      console.info(`[GLB Egypt AutoFloor] rawSpan=${rawSpan.toFixed(1)} autoScale=${autoScale} bounds Y:[${minY.toFixed(2)}, ${maxY.toFixed(2)}] room H=${(maxY-minY).toFixed(2)}m`);
      if (isFinite(minY) && Math.abs(minY) > 0.01) {
        roots.forEach(n => { n.position.y = -minY; });
        rootMeshes.forEach(m => { m.position.y = -minY; });
        result.meshes.forEach(m => m.computeWorldMatrix(true));
      }

      result.meshes.forEach(m => {
        m.checkCollisions = true;
        worldMeshes.push(m as unknown as Mesh);
        arenaGLBMeshes.push(m as unknown as Mesh);
      });
      console.info(`[GLB Egypt] Loaded ${result.meshes.length} meshes, scale=${finalScale}, floor offset=${(-minY).toFixed(2)}`);

    } else {
      // ── Geonosis Arena (Sketchfab, centimetre model) ──
      const url = await fetchBlobUrl("aifound.world.environment.glb");
      const result = await ImportMeshAsync(url, scene, { pluginExtension: ".glb" });
      const ENV_Y_OFFSET = -7.6;
      console.info(`[GLB] meshes=${result.meshes.length} transformNodes=${result.transformNodes.length}`);

      const glbRoots = result.transformNodes.filter(n => !n.parent);
      glbRoots.forEach(n => {
        n.scaling = new Vector3(0.01, 0.01, 0.01);
        n.position.y = ENV_Y_OFFSET;
        console.info(`[GLB] cm→m scaled TN "${n.name}" scale=0.01 pos.y=${n.position.y}`);
      });
      if (glbRoots.length === 0) {
        result.meshes.filter(m => !m.parent).forEach(m => {
          m.scaling = new Vector3(0.01, 0.01, 0.01);
          m.position.y = ENV_Y_OFFSET;
          console.info(`[GLB] cm→m scaled Mesh "${m.name}" scale=0.01 pos.y=${m.position.y}`);
        });
      }
      result.meshes.forEach(m => {
        m.checkCollisions = true;
        worldMeshes.push(m as unknown as Mesh);
        arenaGLBMeshes.push(m as unknown as Mesh);
      });

      const calibMeshes = result.meshes.filter(m =>
        m.name.includes('deadjedi') || m.name.includes('Jango_Fett_Helmet') ||
        m.name.includes('Floor0_') || m.name.includes('Floor.002_'),
      );
      calibMeshes.forEach(m => {
        m.computeWorldMatrix(true);
        console.info(`[GLB CALIB] "${m.name}" worldY=${m.absolutePosition.y.toFixed(3)}`);
      });
      if (calibMeshes.length > 0) {
        const lowestY = Math.min(...calibMeshes.map(m => m.absolutePosition.y));
        console.info(`[GLB] FLOOR HINT: add ${(-lowestY).toFixed(3)} to ENV_Y_OFFSET (current=${ENV_Y_OFFSET}) → final=${(ENV_Y_OFFSET + (-lowestY)).toFixed(3)}`);
      }
      console.info("[AIFoundationsController] Geonosis GLB loaded (" + result.meshes.length + " meshes)");
    }
  } catch (e) {
    console.warn("[AIFoundationsController] Environment GLB failed, using procedural fallback:", e);
    spawnProceduralEnv(scene);
  }
}

// ---------- Workstations (in-arena, no scene transport) ----------
// Minimal footprint per challenge — just the trigger ring and the MegaPanel,
// so nothing blocks the player's interaction with the panel.
function spawnMarkers(scene: Scene): void {
  if (worldMeshes.some(m => m.name.startsWith("aifound-ws"))) return;

  glowLayer = new GlowLayer("aifound-glow", scene);
  glowLayer.intensity = 0.65;

  stations.value.forEach((s, i) => {
    const pos   = new Vector3(s.position.x, s.position.y, s.position.z);
    const col   = difficultyColor(s.challenge.difficulty);
    const chNum = i + 1;
    const id    = s.challenge.challengeId;
    // Yaw so the panel faces the arena centre (0,0)
    const yaw   = Math.atan2(-pos.x, -pos.z);

    // --- Floor trigger ring (marks the play area) ---
    const ringRadius = Math.max(1.5, s.challenge.interaction.radius);
    const ring = MeshBuilder.CreateTorus(
      "aifound-ws-ring-" + id,
      { diameter: ringRadius * 2, thickness: 0.14, tessellation: 64 }, scene,
    );
    ring.position    = pos.clone();
    ring.position.y  = 0.06;
    const ringMat        = new StandardMaterial("aifound-ws-ringmat-" + id, scene);
    ringMat.emissiveColor = col;
    ringMat.diffuseColor  = col;
    ring.material    = ringMat;
    ring.isPickable  = false;
    worldMeshes.push(ring);

    // --- MegaPanel at the station, facing the arena centre ---
    const panel  = new MegaPanel(scene, pos, yaw, worldMeshes);
    const wsBase = stationKeyBase(s);
    if (wsBase) megaPanelByBase.set(wsBase, panel);
    megaPanels.push(panel);

    const colHex = `rgb(${Math.round(col.r*255)},${Math.round(col.g*255)},${Math.round(col.b*255)})`;
    const topic  = s.challenge.topic.replace(/^Chapter \d+[:\s]*/i, "");
    if (chNum === 1) {
      panel.showIdle("START CHALLENGE 1",
        [topic, "Step into the ring · Stages 1–3 · 275 XP"], colHex);
    } else {
      panel.showIdle("START CHALLENGE " + chNum, [topic, "Coming soon"], colHex);
    }
  });

  console.info("[AIFoundationsController] Spawned " + stations.value.length + " challenge stations (ring + MegaPanel)");
}

async function spawnWorld(scene: Scene): Promise<void> {
  await loadEnvironment(scene);
  spawnMarkers(scene);

  // AI History Museum — artifact exhibits on the inner ring with
  // touch-to-play films. GLBs auto-load from entity_assets when present
  // (key: aifound.artifact.<id>.glb); holographic placeholders otherwise.
  if (!touchMgr) touchMgr = new TouchManager(scene);
  if (!worldMeshes.some(m => m.name.startsWith("artifact-"))) {
    spawnMuseum(scene, worldMeshes, touchMgr, async (assetKey: string) => {
      try {
        const url = await fetchBlobUrl(assetKey);
        const result = await ImportMeshAsync(url, scene, { pluginExtension: ".glb" });
        return result.meshes;
      } catch (_) { return null; }
    });
  }

  // Arena CC-BY attribution — floats near spawn point, uses worldMeshes so it's
  // hidden/shown with the rest of the arena on station transport
  spawnArenaAttributionPlaque(scene);
}

function spawnArenaAttributionPlaque(scene: Scene): void {
  // Totem placed 6m in front of avatar spawn (0,2,0), sits on the arena floor
  const totemPos = new Vector3(0, 2, 6);
  spawnInfoTotem("arena-attrib", scene, totemPos, ARENA_ATTRIBUTION.split('\n'), worldMeshes);
}

function disposeWorld(): void {
  // Dispose MegaPanels first (video/HtmlMesh teardown before mesh disposal)
  megaPanels.forEach(p => { try { p.dispose(); } catch (_) {/* */} });
  megaPanels.length = 0;
  megaPanelByBase.clear();
  trial1Engine = null;
  if (touchMgr) { try { touchMgr.dispose(); } catch (_) {/* */} touchMgr = null; }

  // Dispose station scene if active
  stationSceneMeshes.forEach(m => { try { m.dispose(); } catch (_) {/* */} });
  stationSceneMeshes.length = 0;
  stationLights.forEach(l => { try { l.dispose(); } catch (_) {/* */} });
  stationLights.length = 0;
  returnPortalMesh = null;

  // Dispose arena + markers
  worldMeshes.forEach(m => { try { m.dispose(); } catch (_) {/* */} });
  worldMeshes.length = 0;
  arenaGLBMeshes.length = 0;
  collisionGroundMesh = null;

  if (glowLayer) { glowLayer.dispose(); glowLayer = null; }
  blobUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (_) {/* */} });
  blobUrls.length = 0;
}

// ---------- Station key helper ----------
function stationKeyBase(s: Station): string {
  // aifound.station.ch1.what-is-ai  →  aifound.station.ch1
  const match = s.entityName.match(/^(aifound\.station\.ch\d+)/);
  return match ? match[1] : "";
}

// ---------- Per-station config (scale + CC-BY attribution) ----------
// scaleMult:   applied on top of auto-detected unit scale (1.0 = native after cm→m).
//              Calibrate via: targetCeilingHeight ÷ (roomH from console log).
// spawnOffset: null = auto bbox-centre; explicit Vector3 = override after first test run.
//              Set this once the console log shows the correct room dimensions.
// attribution: null = no plaque; string = CC-BY credit (shown on totem after load).
// label:       display name used in the loading indicator.
interface StationConfig {
  scaleMult:   number;
  spawnOffset: Vector3 | null;
  attribution: string | null;
  label?:      string;
}
const STATION_CONFIG: Record<string, StationConfig> = {
  'aifound.station.ch1': {
    // Ballroom target ceiling ≈ 4.0 m. Check console "[GLB AutoFloor] room H=X.Xm"
    // after first load to verify. If H ≠ 4.0, set scaleMult = 4.0 / H.
    scaleMult:   0.5,
    spawnOffset: null,   // update with explicit coords once bounds log confirms position
    attribution: '"Ballsalen på Frogner hovedgård"\nskfb.ly/6RPQr  ·  by Tidvis\nCC BY 4.0',
    label:       'Ballsalen på Frogner',
  },
  // Add ch2–ch7 here as GLBs are supplied
};
const DEFAULT_STATION_CONFIG: StationConfig = { scaleMult: 1.0, spawnOffset: null, attribution: null };

// ---------- Scene-transport feature flag ----------
// false = all 7 workstations live in the arena itself; challenges trigger
//         in place via the challenge-enter overlay (current approach).
// true  = legacy behaviour: walking into a station teleports the avatar
//         into its own GLB scene (transportToStation / transportToArena).
const USE_SCENE_TRANSPORT = false;

// ---------- Opening world selector ----------
// 'geonosis' = original Sketchfab sci-fi arena (default, centimetre model)
// 'egypt'    = Ancient Egyptian Temple Complex (marble.ai, 148 MB, metres model — test render)
const OPENING_WORLD: 'geonosis' | 'egypt' = 'egypt';

// Arena (main environment) attribution — shown on world load
const ARENA_ATTRIBUTION = OPENING_WORLD === 'egypt'
  ? '"Ancient Egyptian Temple Complex"\ngenerated via marble.ai'
  : 'You are entering "Geonosis Arena"\nskfb.ly/6Vq8K  ·  by StrangeUsernames1\nCC BY 4.0';

// ---------- Info Totem (pedestal + large screen) ----------
// Renders an attribution / info sign as a 3-part kiosk:
//   base slab → column → large billboard screen
// `lines` is '\n'-separated; up to 4 lines rendered with auto-sizing.
// `meshList` receives all generated meshes for lifecycle tracking.
function spawnInfoTotem(
  id: string, scene: Scene, floorPos: Vector3,
  lines: string[], meshList: Mesh[],
): void {
  const uid = `aifound-totem-${id}`;

  // Shared dark material for the pedestal structure
  const darkMat = new StandardMaterial(`${uid}-dark`, scene);
  darkMat.diffuseColor  = new Color3(0.06, 0.06, 0.10);
  darkMat.emissiveColor = new Color3(0.03, 0.03, 0.06);
  darkMat.specularColor = new Color3(0.3, 0.3, 0.4);

  // Base slab
  const base = MeshBuilder.CreateBox(`${uid}-base`, { width: 1.6, height: 0.18, depth: 0.55 }, scene);
  base.position.set(floorPos.x, floorPos.y - 1.8 + 0.09, floorPos.z); // sit on floor
  base.material = darkMat;
  meshList.push(base);

  // Column
  const col = MeshBuilder.CreateBox(`${uid}-col`, { width: 0.28, height: 2.2, depth: 0.28 }, scene);
  col.position.set(floorPos.x, floorPos.y - 1.8 + 0.18 + 1.1, floorPos.z);
  col.material = darkMat;
  meshList.push(col);

  // Screen panel — billboard so it always faces the avatar
  const W = 1024, H = 640;
  const screen = MeshBuilder.CreatePlane(`${uid}-screen`, { width: 4.8, height: 3.0 }, scene);
  screen.position.set(floorPos.x, floorPos.y - 1.8 + 0.18 + 2.2 + 1.5, floorPos.z);
  screen.billboardMode = Mesh.BILLBOARDMODE_Y;

  const tex = new DynamicTexture(`${uid}-tex`, { width: W, height: H }, scene);
  const ctx = tex.getContext() as CanvasRenderingContext2D;

  // Background
  ctx.fillStyle = "rgba(4, 10, 22, 0.97)";
  ctx.beginPath(); ctx.roundRect(6, 6, W - 12, H - 12, 22); ctx.fill();

  // Gold top bar
  ctx.fillStyle = "#c8a040";
  ctx.beginPath(); ctx.roundRect(6, 6, W - 12, 14, [22, 22, 0, 0]); ctx.fill();

  // Gold left accent stripe
  ctx.fillStyle = "#c8a040";
  ctx.beginPath(); ctx.roundRect(6, 20, 14, H - 26, [0, 0, 0, 22]); ctx.fill();

  // Text lines
  const lineConfig = [
    { font: "bold 72px sans-serif",    color: "#ffe080", y: 110 },
    { font: "bold 52px sans-serif",    color: "#ffffff", y: 210 },
    { font: "36px sans-serif",         color: "#c0d8ff", y: 310 },
    { font: "32px sans-serif",         color: "#80c8c8", y: 390 },
    { font: "italic 28px sans-serif",  color: "#80c8c8", y: 460 },
  ];
  lines.forEach((line, i) => {
    if (i >= lineConfig.length) return;
    const lc = lineConfig[i];
    ctx.font = lc.font; ctx.fillStyle = lc.color; ctx.textBaseline = "middle";
    // Truncate if too wide
    let t = line;
    const maxW = W - 50;
    while (ctx.measureText(t).width > maxW && t.length > 4) t = t.slice(0, -1);
    if (t.length < line.length) t = t.slice(0, -1) + "…";
    ctx.fillText(t, 36, lc.y);
  });
  tex.update();

  const sMat = new StandardMaterial(`${uid}-smat`, scene);
  sMat.diffuseTexture  = tex;
  sMat.emissiveTexture = tex;
  sMat.disableLighting = true;
  sMat.backFaceCulling = false;
  screen.material = sMat;
  meshList.push(screen);

  console.info(`[AIFoundationsController] Info totem "${id}" spawned at (${floorPos.x.toFixed(1)},${floorPos.y.toFixed(1)},${floorPos.z.toFixed(1)})`);
}

// ---------- Attribution plaque (station) — delegates to totem ----------
function spawnAttributionPlaque(scene: Scene, near: Vector3, text: string): void {
  // Place totem 3m in front of spawn so it's the first thing seen
  const totemPos = new Vector3(near.x, near.y, near.z + 3);
  spawnInfoTotem("station-attrib", scene, totemPos, text.split('\n'), stationSceneMeshes);
}

// ---------- Return portal (inside station scene) ----------
function spawnReturnPortal(scene: Scene, near: Vector3): void {
  // `near` is the avatar spawn point: near.y = floorLevel + 1.8
  // Place cylinder so its centre is 2 m above floor, straddling floor to ceiling.
  // Offset 4 m in +X (right) from spawn — avoids going outside the building on
  // either axis, since XZ bbox centre is always well inside the structure.
  const floorLevel = near.y - 1.8;
  const portalX = near.x + 4;
  const portalZ = near.z;
  const portalY = floorLevel + 2;   // cylinder centre; extends from floor to 4 m

  const portal = MeshBuilder.CreateCylinder(
    "aifound-return-portal",
    { height: 4, diameter: 0.8, tessellation: 16 }, scene,
  );
  portal.position.set(portalX, portalY, portalZ);
  const mat = new StandardMaterial("aifound-return-mat", scene);
  mat.emissiveColor = new Color3(0.9, 1.0, 1.0);
  mat.diffuseColor  = new Color3(0.8, 1.0, 1.0);
  portal.material   = mat;
  stationSceneMeshes.push(portal);
  returnPortalMesh  = portal;

  // Floating label — above the cylinder top (4 m high cylinder + 0.6 m clearance)
  const labelPlane = MeshBuilder.CreatePlane(
    "aifound-return-label", { width: 3.2, height: 0.8 }, scene,
  );
  labelPlane.position.set(portalX, floorLevel + 4.8, portalZ);
  labelPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;

  const tex = new DynamicTexture("aifound-return-tex", { width: 512, height: 128 }, scene);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "rgba(5,20,30,0.9)";
  ctx.beginPath(); ctx.roundRect(4, 4, 504, 120, 16); ctx.fill();
  ctx.fillStyle = "#80ffff"; ctx.font = "bold 48px sans-serif"; ctx.textBaseline = "middle";
  ctx.fillText("↩  Return to Arena", 20, 64);
  tex.update();

  const lmat           = new StandardMaterial("aifound-return-lmat", scene);
  lmat.diffuseTexture  = tex;
  lmat.emissiveTexture = tex;
  lmat.disableLighting = true;
  lmat.backFaceCulling = false;
  labelPlane.material  = lmat;
  stationSceneMeshes.push(labelPlane);

  console.info(`[AIFoundationsController] Return portal spawned at (${portalX.toFixed(1)},${portalY.toFixed(1)},${portalZ.toFixed(1)})`);
}

// ---------- Transport: arena → station scene ----------
async function transportToStation(s: Station, scene: Scene): Promise<void> {
  if (isTransporting) return;
  isTransporting = true;

  const base = stationKeyBase(s);
  if (!base) { isTransporting = false; return; }
  const glbKey = base + ".scene.glb";

  try {
    // Save return position (avatar's current arena spot, Y=2 for floor clearance)
    const avPos = avatarPosition();
    stationReturnPos = avPos
      ? new Vector3(avPos.x, 2, avPos.z)
      : new Vector3(s.position.x, 2, s.position.z);

    await doFadeOut();

    // Show loading indicator (visible through the black fade overlay)
    const stConfig = STATION_CONFIG[base] ?? DEFAULT_STATION_CONFIG;
    isLoadingStation.value   = true;
    loadingStationName.value = stConfig.label != null ? stConfig.label : (s.challenge.topic.replace(/^Chapter \d+[:\s]*/i, '') || base);

    // Hide arena (keep in memory for fast return) — skip collision ground
    arenaGLBMeshes.forEach(m => {
      m.isVisible       = false;
      m.checkCollisions = false;
    });
    // Hide markers too
    worldMeshes.forEach(m => {
      if (m !== collisionGroundMesh && !arenaGLBMeshes.includes(m)) {
        m.isVisible = false;
      }
    });

    // Load station GLB — scale + spawnOffset + attribution from per-station config
    const stationSpawn = await loadGLBAutoFloor(
      glbKey, scene, stationSceneMeshes, stConfig.scaleMult, stConfig.spawnOffset,
    );
    currentStationSpawn = stationSpawn.clone();
    isLoadingStation.value = false;   // loading done; fade-in will reveal the scene

    // Dedicated station ambient light (arena light may be attached to hidden meshes)
    const stLight = new HemisphericLight("aifound-station-ambient", new Vector3(0, 1, 0), scene);
    stLight.intensity   = 1.2;
    stLight.diffuse     = new Color3(0.95, 0.95, 1.0);
    stLight.groundColor = new Color3(0.3, 0.3, 0.4);
    stLight.specular    = new Color3(0.2, 0.2, 0.3);
    stationLights.push(stLight);

    // Dark sci-fi blue background for station
    scene.clearColor = new Color4(0.02, 0.03, 0.12, 1.0);

    // Spawn return portal at building centre, slightly behind spawn point
    spawnReturnPortal(scene, stationSpawn);

    // Teleport avatar to computed building interior
    if (props.avatarNode) {
      props.avatarNode.position.copyFrom(stationSpawn);
    }

    sceneMode.value = 'station';
    insideNow.clear(); // prevent re-triggering arena stations on return

    await doFadeIn();

    // CC-BY attribution plaque (shown after fade-in so it's the first thing seen)
    if (stConfig.attribution) spawnAttributionPlaque(scene, stationSpawn, stConfig.attribution);

    // Emit challenge-enter now that learner is inside the scene
    const c = s.challenge;
    if (c.interaction.promptOnEnter !== false) {
      emit("challenge-enter", { ...c, entityName: s.entityName });
    }
    console.info(`[Transport] → Station "${base}" loaded`);
  } catch (e) {
    console.warn("[Transport] Station transport failed:", e);
    // Roll back: show arena again
    isLoadingStation.value = false;
    currentStationSpawn    = null;
    arenaGLBMeshes.forEach(m => { m.isVisible = true; m.checkCollisions = true; });
    worldMeshes.forEach(m => { if (m !== collisionGroundMesh) m.isVisible = true; });
    fadeOpacity.value = 0;
    fadeVisible.value = false;
  } finally {
    isTransporting = false;
  }
}

// ---------- Transport: station → arena ----------
async function transportToArena(scene: Scene): Promise<void> {
  if (isTransporting || sceneMode.value !== 'station') return;
  isTransporting = true;

  try {
    await doFadeOut();

    // Dispose station GLB + lights
    stationSceneMeshes.forEach(m => { try { m.dispose(); } catch (_) {/* */} });
    stationSceneMeshes.length = 0;
    stationLights.forEach(l => { try { l.dispose(); } catch (_) {/* */} });
    stationLights.length = 0;
    returnPortalMesh = null;
    // Restore arena sky colour
    scene.clearColor = new Color4(0.02, 0.02, 0.08, 1.0);

    // Restore arena
    arenaGLBMeshes.forEach(m => { m.isVisible = true; m.checkCollisions = true; });
    worldMeshes.forEach(m => {
      if (m !== collisionGroundMesh && !arenaGLBMeshes.includes(m)) {
        m.isVisible = true;
      }
    });

    // Teleport avatar back near the pillar they entered, offset radially outward
    // (away from arena centre) so they don't immediately re-trigger the station.
    if (props.avatarNode && stationReturnPos) {
      const rp  = stationReturnPos;
      const len = Math.sqrt(rp.x * rp.x + rp.z * rp.z);
      // Radial outward unit vector; fall back to +X if pillar is at origin
      const nx = len > 0.5 ? rp.x / len : 1.0;
      const nz = len > 0.5 ? rp.z / len : 0.0;
      props.avatarNode.position.set(
        rp.x + nx * 5,   // 5 m away from pillar along the outward radial
        rp.y,
        rp.z + nz * 5,
      );
    }
    stationReturnPos    = null;
    currentStationSpawn = null;
    sceneMode.value = 'arena';

    await doFadeIn();
    console.info("[Transport] ← Returned to Arena");
    void scene; // suppress unused warning
  } catch (e) {
    console.warn("[Transport] Arena return failed:", e);
    fadeOpacity.value = 0;
    fadeVisible.value = false;
  } finally {
    isTransporting = false;
  }
}

// ---------- Load stations from DB ----------
async function loadStations(): Promise<void> {
  try {
    const res = await props.vircadiaWorld.client.connection.query({
      query:
        "SELECT general__entity_name, metadata__key, metadata__jsonb " +
        "FROM entity.entity_metadata " +
        "WHERE metadata__key IN ($1, 'position')",
      parameters: [props.challengeMetadataKey],
    });
    if (!Array.isArray(res.result)) return;
    const byEntity = new Map<string, { position?: Vec3; challenge?: ChallengePayload }>();
    for (const row of res.result as Array<{
      general__entity_name: string; metadata__key: string; metadata__jsonb: unknown;
    }>) {
      const name = row.general__entity_name;
      const slot = byEntity.get(name) ?? {};
      if (row.metadata__key === "position") slot.position = row.metadata__jsonb as Vec3;
      else if (row.metadata__key === props.challengeMetadataKey) slot.challenge = row.metadata__jsonb as ChallengePayload;
      byEntity.set(name, slot);
    }
    const next: Station[] = [];
    for (const [entityName, slot] of byEntity)
      if (slot.challenge && slot.position)
        next.push({ entityName, position: slot.position, challenge: slot.challenge });
    next.sort((a, b) => a.challenge.difficulty - b.challenge.difficulty || a.entityName.localeCompare(b.entityName));
    stations.value = next;
    console.info("[AIFoundationsController] Loaded " + stations.value.length + " challenge stations");
    if (props.scene) await spawnWorld(props.scene);
  } catch (e) {
    const msg = "Failed to load challenge stations: " + String(e);
    console.error(msg); emit("error", msg);
  }
}

watch(() => props.scene, async (scene) => {
  if (scene && stations.value.length && !worldMeshes.length) await spawnWorld(scene);
});

// ---------- Avatar position ----------
function avatarPosition(): Vec3 | null {
  if (props.avatarNode) {
    const p = props.avatarNode.getAbsolutePosition();
    return { x: p.x, y: p.y, z: p.z };
  }
  return null;
}
function horizontalDistance(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x, dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}
function prerequisitesMet(c: ChallengePayload): { ok: boolean; missing: string[] } {
  const missing = c.prerequisites.filter((p) => !completed.has(p));
  return { ok: missing.length === 0, missing };
}

// Arena boundary — if avatar escapes this box, snap them back to centre.
// Geonosis arena fits comfortably within ±40m XZ; 20m height is generous ceiling.
const ARENA_BOUNDS = { xz: 55, yMin: -5, yMax: 22 };

// ---------- Proximity tick ----------
function tick(): void {
  const pos = avatarPosition();
  if (!pos || isTransporting) return;

  // --- Out-of-bounds guardian (arena mode only) ---
  if (sceneMode.value === 'arena') {
    if (
      Math.abs(pos.x) > ARENA_BOUNDS.xz || Math.abs(pos.z) > ARENA_BOUNDS.xz ||
      pos.y < ARENA_BOUNDS.yMin || pos.y > ARENA_BOUNDS.yMax
    ) {
      props.avatarNode?.position.set(0, 2, 0);
      console.info("[AIFoundationsController] Avatar out of bounds — snapped to centre");
      return;
    }
    // Touchable elements (museum artifacts etc.) — prompt + E-key handling
    touchMgr?.tick(pos);
  }

  // --- Station scene: OOB guardian + return portal ---
  if (sceneMode.value === 'station') {
    // Station OOB: if avatar drifts > 80 m from spawn or falls far below floor, snap back
    if (currentStationSpawn) {
      const sp = currentStationSpawn;
      const dx = pos.x - sp.x, dz = pos.z - sp.z;
      if (Math.sqrt(dx * dx + dz * dz) > 80 || pos.y < sp.y - 20) {
        props.avatarNode?.position.copyFrom(sp);
        console.info("[AIFoundationsController] Station OOB — snapped to spawn");
        return;
      }
    }
    // Return portal proximity (2.5 m horizontal)
    if (returnPortalMesh) {
      const pp   = returnPortalMesh.position;
      const dist = horizontalDistance(pos, { x: pp.x, y: pp.y, z: pp.z });
      if (dist <= 2.5 && props.scene) {
        void transportToArena(props.scene);
      }
    }
    return;
  }

  // --- Arena: check station proximity ---
  for (const s of stations.value) {
    const within    = horizontalDistance(pos, s.position) <= s.challenge.interaction.radius;
    const wasInside = insideNow.has(s.challenge.challengeId);
    if (within && !wasInside) {
      insideNow.add(s.challenge.challengeId);
      onEnterStation(s);
    } else if (!within && wasInside) {
      insideNow.delete(s.challenge.challengeId);
    }
  }
}

// ---------- Trial I: stage engine bootstrap ----------
const XAPI_VERB_EXPERIENCED = "http://adlnet.gov/expapi/verbs/experienced";
const XAPI_VERB_COMPLETED   = "http://adlnet.gov/expapi/verbs/completed";

function startTrial1(s: Station): void {
  const panel = megaPanelByBase.get("aifound.station.ch1");
  if (!panel || !props.scene) return;
  if (trial1Engine?.isRunning()) return;

  const c = s.challenge;
  const stageXapi = (stage: StageDef): ChallengeXapi => ({
    objectId:       c.xapi.objectId + "/stage/" + stage.id,
    objectName:     c.xapi.objectName + " — " + stage.title,
    verbOnEnter:    XAPI_VERB_EXPERIENCED,
    verbOnComplete: XAPI_VERB_COMPLETED,
  });

  trial1Engine = new StageEngine("trial1", buildTrial1Stages(), {
    onStageStart: (st, i, n) =>
      console.info(`[Trial1] Stage ${i + 1}/${n}: ${st.title}`),
    emitXapi: (verb, st, result) => {
      const payload = { ...c, xapi: stageXapi(st) };
      const verbId = verb === "completed" ? XAPI_VERB_COMPLETED : XAPI_VERB_EXPERIENCED;
      void sendStatement(verbId, verb, payload,
        result ? { success: result.success, raw: result.xpEarned,
                   score: Math.min(1, result.xpEarned / Math.max(1, st.maxXp)) }
               : undefined);
    },
    onStageComplete: (st, result, total) =>
      console.info(`[Trial1] "${st.title}" +${result.xpEarned} XP (total ${total})`),
    onTrialComplete: (xp) => {
      // Only stages 1–3 exist; full-trial completion fires once all 10 ship.
      panel.showIdle("STAGES 1–3 COMPLETE",
        [`${xp} XP banked`, "Stages 4–10 coming soon"]);
    },
  });

  void trial1Engine.start({ panel, scene: props.scene, awardXp: () => { /* per-stage in v1 */ } });
}

function onEnterStation(s: Station): void {
  const c = s.challenge;
  if (completed.has(c.challengeId)) return;
  const pre = prerequisitesMet(c);
  if (!pre.ok) {
    emit("challenge-locked", { challengeId: c.challengeId, missing: pre.missing });
    return;
  }
  activeChallengeId.value = c.challengeId;
  void sendStatement(c.xapi.verbOnEnter, "experienced", c, undefined);

  // In-arena mode (default): the workstation IS the challenge.
  //   ch1 → Trial I stage engine on the MegaPanel
  //   ch2+ → challenge-enter overlay until their trials are authored
  // Legacy mode (USE_SCENE_TRANSPORT=true): teleport into the station GLB.
  const base = stationKeyBase(s);
  if (USE_SCENE_TRANSPORT && base && props.scene) {
    void transportToStation(s, props.scene);
  } else if (base === "aifound.station.ch1" && props.scene) {
    startTrial1(s);
  } else if (c.interaction.promptOnEnter !== false) {
    emit("challenge-enter", { ...c, entityName: s.entityName });
  }
}

// ---------- Completion ----------
function completeChallenge(challengeId: string, result: CompletionResult = {}): void {
  const s = stations.value.find((x) => x.challenge.challengeId === challengeId);
  if (!s) { emit("error", "completeChallenge: unknown challengeId '" + challengeId + "'"); return; }
  completed.add(challengeId);
  if (activeChallengeId.value === challengeId) activeChallengeId.value = null;
  void sendStatement(s.challenge.xapi.verbOnComplete, result.success === false ? "failed" : "completed", s.challenge, result);
  emit("challenge-complete", { challengeId, result });
}

// ---------- xAPI ----------
function buildActor(): Record<string, unknown> {
  const learner = props.learner;
  if (learner?.account) return { objectType: "Agent", name: learner.name, account: learner.account };
  if (learner?.mbox)    return { objectType: "Agent", name: learner.name, mbox: "mailto:" + learner.mbox };
  const session = props.vircadiaWorld.connectionInfo?.value?.fullSessionId ?? "unknown-session";
  return { objectType: "Agent", name: learner?.name ?? "Anonymous Learner",
    account: { homePage: window.location.origin, name: session } };
}
function buildResult(r?: CompletionResult): Record<string, unknown> | undefined {
  if (!r) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof r.success === "boolean") { out.completion = true; out.success = r.success; }
  const score: Record<string, number> = {};
  if (typeof r.score === "number")  score.scaled = r.score;
  if (typeof r.raw   === "number")  score.raw    = r.raw;
  if (typeof r.min   === "number")  score.min    = r.min;
  if (typeof r.max   === "number")  score.max    = r.max;
  if (Object.keys(score).length)    out.score    = score;
  if (typeof r.durationSeconds === "number")
    out.duration = "PT" + Math.max(0, Math.round(r.durationSeconds)) + "S";
  return Object.keys(out).length ? out : undefined;
}
async function sendStatement(
  verbId: string, verbFallback: string,
  c: ChallengePayload, result?: CompletionResult,
): Promise<void> {
  const statement: Record<string, unknown> = {
    actor:  buildActor(),
    verb:   { id: verbId, display: { "en-US": verbId.split("/").pop() || verbFallback } },
    object: { objectType: "Activity", id: c.xapi.objectId,
      definition: { name: { "en-US": c.xapi.objectName }, description: { "en-US": c.topic },
        type: "http://adlnet.gov/expapi/activities/simulation" } },
    timestamp: new Date().toISOString(),
  };
  const res = buildResult(result);
  if (res) statement.result = res;
  emit("statement-sent", statement);
  if (!props.lrs?.endpoint) { console.info("[xAPI] (not sent — no LRS configured)", statement); return; }
  try {
    const resp = await fetch(props.lrs.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json",
                 "X-Experience-API-Version": "1.0.3",
                 Authorization: props.lrs.auth },
      body: JSON.stringify(statement),
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      emit("error", "LRS rejected statement (" + resp.status + "): " + body);
    }
  } catch (e) { emit("error", "LRS POST failed: " + String(e)); }
}

// ---------- Lifecycle ----------
onMounted(async () => {
  await loadStations();
  pollTimer = window.setInterval(tick, props.pollIntervalMs);
  if (props.reloadIntervalMs && props.reloadIntervalMs > 0)
    reloadTimer = window.setInterval(loadStations, props.reloadIntervalMs);
});
onUnmounted(() => {
  if (pollTimer  !== null) window.clearInterval(pollTimer);
  if (reloadTimer !== null) window.clearInterval(reloadTimer);
  disposeWorld();
});

defineExpose({
  completeChallenge,
  getStations:          () => stations.value,
  getCompleted:         () => Array.from(completed),
  getActiveChallengeId: () => activeChallengeId.value,
  getSceneMode:         () => sceneMode.value,
  reload:               loadStations,
});
</script>
