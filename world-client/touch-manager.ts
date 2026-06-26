/**
 * TouchManager — avatar "touch" interaction for in-world elements.
 *
 * Registers touchable anchors. When the avatar is within range of one, a
 * floating "✋ E — <prompt>" billboard appears above it; pressing E (or
 * clicking any of its meshes) activates it. One shared prompt billboard,
 * nearest-touchable-wins.
 */
import {
    MeshBuilder, StandardMaterial, Vector3, DynamicTexture, Mesh,
    ActionManager, ExecuteCodeAction,
} from "@babylonjs/core";
import type { Scene, AbstractMesh } from "@babylonjs/core";

interface Touchable {
    id: string;
    anchor: Vector3;
    range: number;
    prompt: string;
    onActivate: () => void;
}

export class TouchManager {
    private scene: Scene;
    private touchables: Touchable[] = [];
    private promptPlane: Mesh;
    private promptTex: DynamicTexture;
    private current: Touchable | null = null;
    private keyHandler: (e: KeyboardEvent) => void;

    constructor(scene: Scene) {
        this.scene = scene;

        this.promptTex = new DynamicTexture("touch-prompt-tex",
            { width: 640, height: 128 }, scene);
        const mat = new StandardMaterial("touch-prompt-mat", scene);
        mat.diffuseTexture = this.promptTex;
        mat.emissiveTexture = this.promptTex;
        mat.disableLighting = true;
        mat.backFaceCulling = false;
        mat.diffuseTexture.hasAlpha = true;
        mat.useAlphaFromDiffuseTexture = true;

        this.promptPlane = MeshBuilder.CreatePlane("touch-prompt",
            { width: 2.2, height: 0.44 }, scene);
        this.promptPlane.billboardMode = Mesh.BILLBOARDMODE_ALL;
        this.promptPlane.material = mat;
        this.promptPlane.isPickable = false;
        this.promptPlane.setEnabled(false);

        this.keyHandler = (e: KeyboardEvent) => {
            if (e.key !== "e" && e.key !== "E") return;
            const tag = (document.activeElement?.tagName || "").toUpperCase();
            if (tag === "INPUT" || tag === "TEXTAREA") return;  // typing in chat
            if (this.current) this.current.onActivate();
        };
        window.addEventListener("keydown", this.keyHandler);
    }

    /**
     * Register a touchable element.
     * @param meshes  optional pickable meshes — clicking them also activates
     *                (when the avatar is in range)
     */
    register(id: string, anchor: Vector3, range: number, prompt: string,
        onActivate: () => void, meshes: AbstractMesh[] = []): void {
        const t: Touchable = { id, anchor: anchor.clone(), range, prompt, onActivate };
        this.touchables.push(t);
        meshes.forEach(m => {
            m.isPickable = true;
            if (!m.actionManager) m.actionManager = new ActionManager(this.scene);
            m.actionManager.registerAction(new ExecuteCodeAction(
                ActionManager.OnPickTrigger, () => {
                    if (this.current?.id === id) t.onActivate();
                }));
        });
    }

    /** Call from the controller's poll tick with the avatar position. */
    tick(pos: { x: number; y: number; z: number }): void {
        let best: Touchable | null = null;
        let bestD = Infinity;
        for (const t of this.touchables) {
            const dx = pos.x - t.anchor.x, dz = pos.z - t.anchor.z;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d <= t.range && d < bestD) { best = t; bestD = d; }
        }
        if (best === this.current) return;
        this.current = best;
        if (!best) { this.promptPlane.setEnabled(false); return; }

        // redraw prompt
        const ctx = this.promptTex.getContext() as CanvasRenderingContext2D;
        ctx.clearRect(0, 0, 640, 128);
        ctx.fillStyle = "rgba(6,10,26,0.88)";
        ctx.beginPath(); ctx.roundRect(4, 4, 632, 120, 24); ctx.fill();
        ctx.strokeStyle = "#46c8b4"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.roundRect(4, 4, 632, 120, 24); ctx.stroke();
        ctx.font = "bold 52px sans-serif"; ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("✋ E — " + best.prompt, 320, 66);
        this.promptTex.update();

        this.promptPlane.position = best.anchor.add(new Vector3(0, 2.4, 0));
        this.promptPlane.setEnabled(true);
    }

    dispose(): void {
        window.removeEventListener("keydown", this.keyHandler);
        try { this.promptPlane.dispose(); } catch (_) { /* */ }
        try { this.promptTex.dispose(); } catch (_) { /* */ }
        this.touchables.length = 0;
        this.current = null;
    }
}
