/**
 * AI History Museum — artifacts of the devices that led to the age of AI,
 * dispersed on an inner ring of the arena between spawn and the challenge
 * workstations.
 *
 * Each artifact = plinth + exhibit + billboard placard.
 *   • Exhibit: tries to load a real GLB from entity_assets with key
 *     "aifound.artifact.<id>.glb"; until one is uploaded, a slowly rotating
 *     holographic polyhedron stands in.
 *   • Touch (E key / click, via TouchManager): the placard plays a short
 *     film about the device, then returns to its label.
 */
import {
    MeshBuilder, StandardMaterial, Color3, Vector3,
    DynamicTexture, Mesh, VideoTexture,
} from "@babylonjs/core";
import type { Scene, AbstractMesh, Observer } from "@babylonjs/core";
import type { TouchManager } from "./touch-manager";

export interface ArtifactDef {
    id: string;
    name: string;
    year: string;
    blurb: string;
    videoUrl: string;
    x: number;
    z: number;
}

// PLACEHOLDER film until per-device clips are produced (CORS-open, verified).
const PLACEHOLDER_VIDEO =
    "https://media.sejal.org/course-recordings/metagenomics-mini-course/metagenomics-mini-course-sls-c-cover.mp4";

export const AI_ARTIFACTS: ArtifactDef[] = [
    { id: "abacus", name: "The Abacus", year: "c. 2400 BC",
      blurb: "The first device to externalise calculation",
      videoUrl: PLACEHOLDER_VIDEO, x: 12.9, z: 5.4 },
    { id: "jacquard-loom", name: "Jacquard Loom", year: "1804",
      blurb: "Punch cards — the first programmable machine",
      videoUrl: PLACEHOLDER_VIDEO, x: 6.5, z: 15.7 },
    { id: "analytical-engine", name: "Analytical Engine", year: "1837",
      blurb: "Babbage's design; Ada Lovelace wrote its first program",
      videoUrl: PLACEHOLDER_VIDEO, x: -5.4, z: 12.9 },
    { id: "hollerith", name: "Hollerith Tabulator", year: "1890",
      blurb: "Tabulating machines turned data into an industry",
      videoUrl: PLACEHOLDER_VIDEO, x: -15.7, z: 6.5 },
    { id: "turing-bombe", name: "Turing Bombe", year: "1940",
      blurb: "Turing's electromechanical codebreaker",
      videoUrl: PLACEHOLDER_VIDEO, x: -12.9, z: -5.4 },
    { id: "eniac", name: "ENIAC", year: "1945",
      blurb: "The first general-purpose electronic computer",
      videoUrl: PLACEHOLDER_VIDEO, x: -6.5, z: -15.7 },
    { id: "perceptron", name: "Perceptron Mark I", year: "1958",
      blurb: "Rosenblatt's machine — the first neural network hardware",
      videoUrl: PLACEHOLDER_VIDEO, x: 5.4, z: -12.9 },
    { id: "deep-blue", name: "IBM Deep Blue", year: "1997",
      blurb: "The machine that beat Kasparov",
      videoUrl: PLACEHOLDER_VIDEO, x: 15.7, z: -6.5 },
];

/** Optional GLB loader supplied by the controller (entity_assets fetch). */
export type ArtifactGlbLoader = (assetKey: string) => Promise<AbstractMesh[] | null>;

const ACCENT = new Color3(0.27, 0.78, 0.71);

export function spawnMuseum(
    scene: Scene, sink: Mesh[], touch: TouchManager,
    loadGlb?: ArtifactGlbLoader,
): void {
    AI_ARTIFACTS.forEach((a, i) => spawnArtifact(scene, sink, touch, a, i, loadGlb));
    console.info("[AIMuseum] Spawned " + AI_ARTIFACTS.length + " artifact exhibits");
}

function drawPlacard(tex: DynamicTexture, a: ArtifactDef): void {
    const W = 768, H = 432;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(6,9,24,0.94)";
    ctx.beginPath(); ctx.roundRect(4, 4, W - 8, H - 8, 18); ctx.fill();
    ctx.strokeStyle = "#46c8b4"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(4, 4, W - 8, H - 8, 18); ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "bold 58px sans-serif"; ctx.fillStyle = "#46c8b4";
    ctx.fillText(a.name, W / 2, 92);
    ctx.font = "bold 40px sans-serif"; ctx.fillStyle = "#ffd24a";
    ctx.fillText(a.year, W / 2, 162);
    ctx.font = "30px sans-serif"; ctx.fillStyle = "#c9d8ff";
    // crude two-line wrap
    const words = a.blurb.split(" ");
    let l1 = "", l2 = "";
    for (const w of words) {
        if (ctx.measureText(l1 + " " + w).width < W - 80 && !l2) l1 = (l1 + " " + w).trim();
        else l2 = (l2 + " " + w).trim();
    }
    ctx.fillText(l1, W / 2, 236);
    if (l2) ctx.fillText(l2, W / 2, 278);
    ctx.font = "italic 30px sans-serif"; ctx.fillStyle = "#5580aa";
    ctx.fillText("✋ Touch to see its story", W / 2, 372);
    tex.update();
}

function spawnArtifact(
    scene: Scene, sink: Mesh[], touch: TouchManager,
    a: ArtifactDef, index: number, loadGlb?: ArtifactGlbLoader,
): void {
    const base = new Vector3(a.x, 0, a.z);

    // --- Plinth ---
    const plinth = MeshBuilder.CreateCylinder("artifact-plinth-" + a.id,
        { height: 1.0, diameter: 1.2, tessellation: 24 }, scene);
    plinth.position = new Vector3(a.x, 0.5, a.z);
    const plMat = new StandardMaterial("artifact-plmat-" + a.id, scene);
    plMat.diffuseColor = new Color3(0.09, 0.10, 0.16);
    plMat.emissiveColor = ACCENT.scale(0.07);
    plinth.material = plMat;
    plinth.checkCollisions = true;
    sink.push(plinth);

    // --- Exhibit: hologram placeholder, swapped for a GLB if one exists ---
    const holo = MeshBuilder.CreatePolyhedron("artifact-holo-" + a.id,
        { type: index % 5, size: 0.42 }, scene);
    holo.position = new Vector3(a.x, 1.65, a.z);
    const holoMat = new StandardMaterial("artifact-holomat-" + a.id, scene);
    holoMat.emissiveColor = ACCENT;
    holoMat.diffuseColor = ACCENT.scale(0.3);
    holoMat.alpha = 0.65;
    holoMat.wireframe = true;
    holo.material = holoMat;
    holo.isPickable = true;
    sink.push(holo);

    // slow rotation; observer removed automatically when the mesh is disposed
    const obs: Observer<Scene> = scene.onBeforeRenderObservable.add(() => {
        holo.rotation.y += 0.006;
        holo.rotation.x += 0.0023;
    });
    holo.onDisposeObservable.add(() => { scene.onBeforeRenderObservable.remove(obs); });

    // Try to upgrade to the real GLB (entity_assets key: aifound.artifact.<id>.glb)
    if (loadGlb) {
        void loadGlb("aifound.artifact." + a.id + ".glb").then(meshes => {
            if (!meshes || !meshes.length) return;
            // Fit the model into a ~1.3 m cube above the plinth
            meshes.forEach(m => m.computeWorldMatrix(true));
            let minV = new Vector3(Infinity, Infinity, Infinity);
            let maxV = new Vector3(-Infinity, -Infinity, -Infinity);
            meshes.forEach(m => {
                const b = m.getBoundingInfo().boundingBox;
                minV = Vector3.Minimize(minV, b.minimumWorld);
                maxV = Vector3.Maximize(maxV, b.maximumWorld);
            });
            const span = Math.max(maxV.x - minV.x, maxV.y - minV.y, maxV.z - minV.z, 0.001);
            const scale = 1.3 / span;
            const root = meshes.find(m => !m.parent) ?? meshes[0];
            root.scaling.setAll(scale);
            root.computeWorldMatrix(true);
            // place model centre above plinth top
            const cx = (minV.x + maxV.x) / 2, cy = minV.y, cz = (minV.z + maxV.z) / 2;
            root.position.addInPlace(new Vector3(
                a.x - cx * scale, 1.05 - cy * scale, a.z - cz * scale));
            meshes.forEach(m => { m.isPickable = true; sink.push(m as Mesh); });
            holo.dispose();   // placeholder replaced
            console.info("[AIMuseum] Loaded GLB for " + a.id);
        }).catch(() => { /* placeholder stays */ });
    }

    // --- Placard (billboard; doubles as the video screen) ---
    const placard = MeshBuilder.CreatePlane("artifact-placard-" + a.id,
        { width: 1.9, height: 1.07 }, scene);
    placard.position = new Vector3(a.x, 2.75, a.z);
    placard.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const tex = new DynamicTexture("artifact-tex-" + a.id, { width: 768, height: 432 }, scene);
    drawPlacard(tex, a);
    const pMat = new StandardMaterial("artifact-pmat-" + a.id, scene);
    pMat.diffuseTexture = tex;
    pMat.emissiveTexture = tex;
    pMat.disableLighting = true;
    pMat.backFaceCulling = false;
    placard.material = pMat;
    placard.isPickable = true;
    sink.push(placard);

    // --- Touch: play the artifact film on the placard ---
    let playing = false;
    const activate = () => {
        if (playing) return;
        playing = true;
        const vt = new VideoTexture("artifact-video-" + a.id, a.videoUrl, scene,
            false, false, VideoTexture.TRILINEAR_SAMPLINGMODE,
            { autoPlay: true, muted: false, loop: false });
        pMat.diffuseTexture = vt;
        pMat.emissiveTexture = vt;
        const restore = () => {
            try { vt.video.pause(); vt.dispose(); } catch (_) { /* */ }
            pMat.diffuseTexture = tex;
            pMat.emissiveTexture = tex;
            playing = false;
        };
        vt.video.onended = restore;
        vt.video.onerror = restore;
        vt.video.play().catch(restore);
    };

    touch.register("artifact-" + a.id, base, 3.0,
        a.name, activate, [placard, plinth, holo]);
}
