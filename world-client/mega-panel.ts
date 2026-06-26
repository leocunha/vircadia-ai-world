/**
 * MegaPanel — the 80″ in-world digital display for challenge workstations.
 *
 * Three modes:
 *   idle  — DynamicTexture attract screen (title + hint)
 *   video — VideoTexture (MP4/HLS, spatial-ish audio), click-to-start
 *   html  — live interactive DOM via HtmlMesh (isCanvasOverlay mode, works on
 *           WebGL AND WebGPU since it composites the element over the canvas)
 *
 * Physical equivalence: an 80″ 16:9 TV is 1.77 m × 1.00 m. We render the
 * screen at 2.4 m × 1.35 m (same ratio, ~35 % over-size) so text is legible
 * at the 2–4 m viewing distance typical for a standing avatar.
 */
import {
    MeshBuilder, StandardMaterial, Color3, Vector3,
    DynamicTexture, Mesh, VideoTexture,
    ActionManager, ExecuteCodeAction,
} from "@babylonjs/core";
import type { Scene } from "@babylonjs/core";
import { HtmlMesh, HtmlMeshRenderer } from "@babylonjs/addons";

const SCREEN_W = 4.8;     // metres (2× — content readable from ring edge)
const SCREEN_H = 2.7;     // metres (16:9)
const SCREEN_CENTER_Y = 1.95;  // bottom edge ~0.6 m, top ~3.3 m

// One HtmlMeshRenderer per scene (creating two breaks the CSS sync)
let htmlRendererScene: Scene | null = null;
let htmlRenderer: HtmlMeshRenderer | null = null;
function ensureHtmlRenderer(scene: Scene): HtmlMeshRenderer {
    if (htmlRenderer && htmlRendererScene === scene) return htmlRenderer;
    htmlRenderer = new HtmlMeshRenderer(scene);
    htmlRendererScene = scene;
    return htmlRenderer;
}

export class MegaPanel {
    private scene: Scene;
    private meshes: Mesh[] = [];
    private screen: Mesh;
    private screenMat: StandardMaterial;
    private idleTex: DynamicTexture | null = null;
    private videoTex: VideoTexture | null = null;
    private htmlMesh: HtmlMesh | null = null;
    private pos: Vector3;
    private yaw: number;
    private clickHandler: (() => void) | null = null;

    /**
     * @param scene  Babylon scene
     * @param pos    floor position of the panel (Y ignored, panel self-floors)
     * @param yaw    rotation so the screen faces the arena centre
     * @param sink   optional array that receives all created meshes (for
     *               bulk show/hide alongside other world meshes)
     */
    constructor(scene: Scene, pos: Vector3, yaw: number, sink?: Mesh[]) {
        this.scene = scene;
        this.pos = pos.clone();
        this.yaw = yaw;

        const id = "megapanel-" + Math.round(pos.x) + "-" + Math.round(pos.z);

        // --- Stanchions (twin legs) ---
        for (const side of [-1, 1]) {
            const leg = MeshBuilder.CreateBox(id + "-leg" + side,
                { width: 0.12, height: SCREEN_CENTER_Y, depth: 0.12 }, scene);
            // local X offset rotated by yaw
            const lx = side * (SCREEN_W / 2 - 0.2);
            leg.position = new Vector3(
                pos.x + Math.cos(yaw) * lx,
                SCREEN_CENTER_Y / 2,
                pos.z - Math.sin(yaw) * lx,
            );
            const legMat = new StandardMaterial(id + "-legmat" + side, scene);
            legMat.diffuseColor = new Color3(0.06, 0.07, 0.1);
            leg.material = legMat;
            leg.checkCollisions = true;
            this.meshes.push(leg);
        }

        // --- Bezel frame (slightly larger dark box behind the screen) ---
        const bezel = MeshBuilder.CreateBox(id + "-bezel",
            { width: SCREEN_W + 0.16, height: SCREEN_H + 0.16, depth: 0.10 }, scene);
        bezel.position = new Vector3(pos.x, SCREEN_CENTER_Y, pos.z);
        bezel.rotation.y = yaw;
        const bezelMat = new StandardMaterial(id + "-bezelmat", scene);
        bezelMat.diffuseColor = new Color3(0.04, 0.05, 0.08);
        bezelMat.emissiveColor = new Color3(0.02, 0.05, 0.08);
        bezel.material = bezelMat;
        bezel.checkCollisions = true;
        this.meshes.push(bezel);

        // --- Screen plane (sits 6 cm in front of bezel face) ---
        this.screen = MeshBuilder.CreatePlane(id + "-screen",
            { width: SCREEN_W, height: SCREEN_H }, scene);
        const fwd = this.facing();
        this.screen.position = new Vector3(
            pos.x + fwd.x * 0.06, SCREEN_CENTER_Y, pos.z + fwd.z * 0.06);
        // CreatePlane's front face points local -Z; without the π flip the
        // viewer on the facing side sees the BACK of the plane (mirrored text).
        this.screen.rotation.y = yaw + Math.PI;
        this.screenMat = new StandardMaterial(id + "-screenmat", scene);
        this.screenMat.disableLighting = true;
        this.screenMat.backFaceCulling = false;
        this.screen.material = this.screenMat;
        this.screen.isPickable = true;
        this.meshes.push(this.screen);

        // Click routing
        this.screen.actionManager = new ActionManager(scene);
        this.screen.actionManager.registerAction(new ExecuteCodeAction(
            ActionManager.OnPickTrigger, () => { this.clickHandler?.(); }));

        if (sink) sink.push(...this.meshes);
    }

    /** Unit vector the screen faces (toward arena centre). */
    private facing(): Vector3 {
        return new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    }

    onScreenClick(fn: (() => void) | null): void { this.clickHandler = fn; }

    // ------------------------------------------------------------- idle
    showIdle(title: string, lines: string[] = [], accent = "#46c8b4"): void {
        this.teardownModes();
        const W = 1024, H = 576;
        this.idleTex = new DynamicTexture("megapanel-idle", { width: W, height: H }, this.scene);
        const ctx = this.idleTex.getContext() as CanvasRenderingContext2D;
        ctx.fillStyle = "#06081a";
        ctx.fillRect(0, 0, W, H);
        // scanline flavour
        ctx.fillStyle = "rgba(70,200,180,0.04)";
        for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2);
        // accent border
        ctx.strokeStyle = accent; ctx.lineWidth = 6;
        ctx.strokeRect(14, 14, W - 28, H - 28);
        // title
        ctx.font = "bold 84px sans-serif"; ctx.fillStyle = accent;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(title, W / 2, H / 2 - (lines.length ? 60 : 0));
        // lines
        ctx.font = "40px sans-serif"; ctx.fillStyle = "#c9d8ff";
        lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + 50 + i * 58));
        this.idleTex.update();
        this.screenMat.emissiveTexture = this.idleTex;
        this.screenMat.diffuseTexture = this.idleTex;
    }

    // ------------------------------------------------------------ video
    /**
     * Plays a video on the panel. Resolves when playback ends.
     * Starts on the next screen click (browser gesture requirement for audio).
     */
    playVideo(url: string, opts: { clickToStart?: boolean } = {}): Promise<void> {
        return new Promise((resolve) => {
            const start = () => {
                this.teardownModes();
                this.videoTex = new VideoTexture("megapanel-video", url, this.scene,
                    false, false, VideoTexture.TRILINEAR_SAMPLINGMODE,
                    { autoPlay: true, muted: false, loop: false });
                this.screenMat.emissiveTexture = this.videoTex;
                this.screenMat.diffuseTexture = this.videoTex;
                const vid = this.videoTex.video;
                vid.onended = () => resolve();
                vid.onerror = () => resolve();           // never hard-block a stage
                vid.play().catch(() => resolve());
            };
            if (opts.clickToStart === false) start();
            else this.onScreenClick(() => { this.onScreenClick(null); start(); });
        });
    }

    // ------------------------------------------------------------- html
    /**
     * Shows a live DOM element on the panel via HtmlMesh (canvas-overlay mode).
     * Element is sized in CSS pixels; 960×540 maps cleanly onto the 16:9 screen.
     */
    showHtml(element: HTMLElement, pxW = 960, pxH = 540): void {
        this.teardownModes();
        ensureHtmlRenderer(this.scene);
        this.htmlMesh = new HtmlMesh(this.scene, "megapanel-html-" + Date.now(),
            { isCanvasOverlay: true, captureOnPointerEnter: true });
        element.style.width = pxW + "px";
        element.style.height = pxH + "px";
        this.htmlMesh.setContent(element, SCREEN_W, SCREEN_H);
        const fwd = this.facing();
        this.htmlMesh.position = new Vector3(
            this.pos.x + fwd.x * 0.09, SCREEN_CENTER_Y, this.pos.z + fwd.z * 0.09);
        this.htmlMesh.rotation.y = this.yaw + Math.PI; // HtmlMesh faces -Z by default
        // darken the GL screen behind so the DOM pops
        this.screenMat.emissiveTexture = null;
        this.screenMat.diffuseTexture = null;
        this.screenMat.emissiveColor = new Color3(0.01, 0.01, 0.02);
    }

    clearHtml(): void {
        if (this.htmlMesh) { try { this.htmlMesh.dispose(); } catch (_) { /* */ } this.htmlMesh = null; }
    }

    // -------------------------------------------------------- lifecycle
    private teardownModes(): void {
        if (this.videoTex) {
            try { this.videoTex.video.pause(); this.videoTex.dispose(); } catch (_) { /* */ }
            this.videoTex = null;
        }
        if (this.idleTex) { try { this.idleTex.dispose(); } catch (_) { /* */ } this.idleTex = null; }
        this.clearHtml();
    }

    dispose(): void {
        this.teardownModes();
        this.meshes.forEach(m => { try { m.dispose(); } catch (_) { /* */ } });
        this.meshes.length = 0;
    }
}
