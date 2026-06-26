/**
 * StageEngine — linear challenge-stage state machine with XP ledger.
 *
 * Runs StageDefs sequentially; each stage's run() resolves with the XP it
 * earned. Progress (stage index + XP) persists to localStorage so a page
 * reload resumes mid-trial. Every transition is reported through hooks so
 * the host can emit xAPI statements and update HUD/panel chrome.
 */
import type { MegaPanel } from "./mega-panel";
import type { Scene } from "@babylonjs/core";

export interface StageContext {
    panel: MegaPanel;
    scene: Scene;
    /** Earn XP mid-stage (e.g. per question). Already counted in StageResult. */
    awardXp: (amount: number) => void;
}

export interface StageResult {
    xpEarned: number;
    success: boolean;
    detail?: Record<string, unknown>;
}

export interface StageDef {
    id: string;          // short slug, e.g. "briefing"
    title: string;       // display name, e.g. "Stage 1 — The Question"
    maxXp: number;
    run: (ctx: StageContext) => Promise<StageResult>;
}

export interface EngineHooks {
    onStageStart?: (stage: StageDef, index: number, total: number) => void;
    onStageComplete?: (stage: StageDef, result: StageResult, totalXp: number) => void;
    onTrialComplete?: (totalXp: number, maxXp: number) => void;
    /** Emit an xAPI statement for a stage transition. */
    emitXapi?: (verb: "experienced" | "completed", stage: StageDef, result?: StageResult) => void;
}

interface SavedProgress { stageIdx: number; xp: number; }

export class StageEngine {
    private stages: StageDef[];
    private hooks: EngineHooks;
    private storageKey: string;
    private running = false;
    totalXp = 0;

    constructor(trialId: string, stages: StageDef[], hooks: EngineHooks = {}) {
        this.stages = stages;
        this.hooks = hooks;
        this.storageKey = "aifound.trial." + trialId;
    }

    get maxXp(): number { return this.stages.reduce((a, s) => a + s.maxXp, 0); }

    private load(): SavedProgress {
        try {
            const raw = localStorage.getItem(this.storageKey);
            if (raw) return JSON.parse(raw) as SavedProgress;
        } catch (_) { /* */ }
        return { stageIdx: 0, xp: 0 };
    }

    private save(p: SavedProgress): void {
        try { localStorage.setItem(this.storageKey, JSON.stringify(p)); } catch (_) { /* */ }
    }

    /** Reset saved progress (replay the trial from stage 1). */
    reset(): void {
        try { localStorage.removeItem(this.storageKey); } catch (_) { /* */ }
    }

    isRunning(): boolean { return this.running; }

    /**
     * Run all remaining stages from saved progress. Safe to call once per
     * entry; re-entry while running is ignored.
     */
    async start(ctx: StageContext): Promise<void> {
        if (this.running) return;
        this.running = true;
        const progress = this.load();
        this.totalXp = progress.xp;

        try {
            for (let i = progress.stageIdx; i < this.stages.length; i++) {
                const stage = this.stages[i];
                this.hooks.onStageStart?.(stage, i, this.stages.length);
                this.hooks.emitXapi?.("experienced", stage);

                let mid = 0;
                const result = await stage.run({
                    ...ctx,
                    awardXp: (n) => { mid += n; },
                });
                // run() returns total stage XP; mid-stage awards are informative only
                void mid;
                this.totalXp += result.xpEarned;
                this.save({ stageIdx: i + 1, xp: this.totalXp });

                this.hooks.emitXapi?.("completed", stage, result);
                this.hooks.onStageComplete?.(stage, result, this.totalXp);
            }
            this.hooks.onTrialComplete?.(this.totalXp, this.maxXp);
        } finally {
            this.running = false;
        }
    }
}
