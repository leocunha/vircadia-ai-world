/**
 * Trial I — "What Is AI?"  (Chapter 1: Delving into What AI Means)
 *
 * Stages 1–3 of 10 (build order phase 1):
 *   1. Briefing video          — VideoTexture on the MegaPanel
 *   2. Human or Machine?       — rapid-fire DOM widget (HtmlMesh)
 *   3. The Seven Activities    — tap-match DOM widget (HtmlMesh)
 *
 * Widgets are plain-DOM (no Vue runtime inside HtmlMesh) styled to match
 * the arena's dark sci-fi look. Each stage resolves with its earned XP.
 */
import type { StageDef, StageContext, StageResult } from "./stage-engine";

// Stage-1 film. PLACEHOLDER until the Trial-I "What is intelligence?" film is
// produced — currently the metagenomics course cover (verified CORS-open MP4).
export const TRIAL1_VIDEO_URL =
    "https://media.sejal.org/course-recordings/metagenomics-mini-course/metagenomics-mini-course-sls-c-cover.mp4";

/* ────────────────────────────────────────────────────────────────────────
 *  Shared widget chrome
 * ──────────────────────────────────────────────────────────────────────── */
const ACCENT = "#46c8b4";

function widgetShell(title: string, xpLabel: string): {
    root: HTMLElement; body: HTMLElement; xpEl: HTMLElement;
} {
    const root = document.createElement("div");
    root.style.cssText =
        "box-sizing:border-box;display:flex;flex-direction:column;" +
        "background:#06081a;color:#dde8ff;font-family:system-ui,sans-serif;" +
        `border:3px solid ${ACCENT};border-radius:6px;overflow:hidden;` +
        "user-select:none;cursor:default;";
    const head = document.createElement("div");
    head.style.cssText =
        "display:flex;justify-content:space-between;align-items:center;" +
        `padding:10px 18px;border-bottom:1px solid ${ACCENT}44;` +
        "background:#0a0e24;flex:0 0 auto;";
    const h = document.createElement("div");
    h.textContent = title;
    h.style.cssText = `font-weight:800;font-size:20px;letter-spacing:.06em;color:${ACCENT};`;
    const xpEl = document.createElement("div");
    xpEl.textContent = xpLabel;
    xpEl.style.cssText = "font-weight:700;font-size:18px;color:#ffd24a;";
    head.appendChild(h); head.appendChild(xpEl);
    const body = document.createElement("div");
    body.style.cssText = "flex:1 1 auto;display:flex;flex-direction:column;" +
        "align-items:center;justify-content:center;padding:14px 22px;gap:12px;";
    root.appendChild(head); root.appendChild(body);
    return { root, body, xpEl };
}

function bigButton(label: string, color = ACCENT): HTMLButtonElement {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText =
        `background:${color};color:#04101c;border:none;border-radius:8px;` +
        "font-size:22px;font-weight:800;padding:14px 34px;cursor:pointer;" +
        "letter-spacing:.04em;";
    return b;
}

function resultScreen(body: HTMLElement, headline: string, sub: string,
    onNext: () => void, nextLabel = "CONTINUE ▶"): void {
    body.innerHTML = "";
    const h = document.createElement("div");
    h.textContent = headline;
    h.style.cssText = `font-size:40px;font-weight:900;color:${ACCENT};`;
    const s = document.createElement("div");
    s.textContent = sub;
    s.style.cssText = "font-size:20px;color:#9fb4d8;text-align:center;";
    const btn = bigButton(nextLabel);
    btn.onclick = onNext;
    body.appendChild(h); body.appendChild(s); body.appendChild(btn);
}

/* ────────────────────────────────────────────────────────────────────────
 *  Stage 2 — Human or Machine?
 * ──────────────────────────────────────────────────────────────────────── */
interface HomItem { text: string; can: boolean; why: string; }
const HOM_ITEMS: HomItem[] = [
    { text: "Spot a tumour in 10,000 X-rays in minutes", can: true,
      why: "Pattern recognition at scale is AI's home turf." },
    { text: "Truly understand the meaning of a poem it writes", can: false,
      why: "AI manipulates language patterns — it doesn't experience meaning." },
    { text: "Beat a grandmaster at chess", can: true,
      why: "Search + evaluation over rules: solved since 1997." },
    { text: "Feel proud after winning", can: false,
      why: "Emotion requires consciousness AI doesn't have." },
    { text: "Translate a live speech in real time", can: true,
      why: "Sequence-to-sequence learning handles this today." },
    { text: "Choose its own life goals", can: false,
      why: "AI optimises goals we give it — it doesn't originate them." },
    { text: "Recommend your next favourite song", can: true,
      why: "Learning your taste from data is classic machine learning." },
    { text: "Separate fact from belief without provable data", can: false,
      why: "Chapter 1's hardest activity — validation needs provable sources." },
    { text: "Steer a car down a motorway", can: true,
      why: "Sense → reason → act, thousands of times a second." },
    { text: "Be conscious that it exists", can: false,
      why: "Simulation of thought is not awareness of self." },
];
const HOM_XP_PER = 10;
const HOM_SECONDS = 12;

function runHumanOrMachine(): { el: HTMLElement; done: Promise<StageResult> } {
    const { root, body, xpEl } = widgetShell("STAGE 2 · HUMAN OR MACHINE?", "0 XP");
    let resolveDone!: (r: StageResult) => void;
    const done = new Promise<StageResult>(res => { resolveDone = res; });

    let idx = -1, xp = 0, streak = 0, bonus = 0;
    let timer: number | null = null;

    const intro = () => {
        body.innerHTML = "";
        const p = document.createElement("div");
        p.innerHTML = "Ten claims. <b>12 seconds</b> each.<br>" +
            "Can today's AI really do it — or is that a human-only power?<br>" +
            "<span style='color:#ffd24a'>3-in-a-row streak = +25 XP bonus</span>";
        p.style.cssText = "font-size:22px;text-align:center;line-height:1.6;color:#c9d8ff;";
        const btn = bigButton("START ▶");
        btn.onclick = next;
        body.appendChild(p); body.appendChild(btn);
    };

    const finish = () => {
        if (timer) { clearInterval(timer); timer = null; }
        const total = xp + bonus;
        resultScreen(body,
            `${total} XP`,
            `${xp / HOM_XP_PER} of ${HOM_ITEMS.length} correct` +
            (bonus ? `  ·  +${bonus} streak bonus` : ""),
            () => resolveDone({
                xpEarned: total, success: xp >= HOM_XP_PER * 6,
                detail: { correct: xp / HOM_XP_PER, bonus },
            }));
    };

    const next = () => {
        idx++;
        if (idx >= HOM_ITEMS.length) { finish(); return; }
        const item = HOM_ITEMS[idx];
        body.innerHTML = "";

        const prog = document.createElement("div");
        prog.textContent = `${idx + 1} / ${HOM_ITEMS.length}`;
        prog.style.cssText = "font-size:15px;color:#5a6f94;";
        const claim = document.createElement("div");
        claim.textContent = "“" + item.text + "”";
        claim.style.cssText =
            "font-size:27px;font-weight:700;text-align:center;line-height:1.4;" +
            "min-height:80px;display:flex;align-items:center;color:#eef4ff;";
        const clock = document.createElement("div");
        clock.style.cssText = "font-size:30px;font-weight:900;color:#ffd24a;";
        let left = HOM_SECONDS;
        clock.textContent = String(left);

        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:18px;";
        const canBtn = bigButton("✔ AI CAN", "#46c8b4");
        const cantBtn = bigButton("✘ AI CAN'T (yet)", "#e8743b");

        const answer = (saidCan: boolean | null) => {
            if (timer) { clearInterval(timer); timer = null; }
            const correct = saidCan !== null && saidCan === item.can;
            if (correct) { xp += HOM_XP_PER; streak++; }
            else streak = 0;
            if (streak > 0 && streak % 3 === 0) bonus += 25;
            xpEl.textContent = (xp + bonus) + " XP";
            // feedback flash
            body.innerHTML = "";
            const mark = document.createElement("div");
            mark.textContent = correct ? "✔ CORRECT" : (saidCan === null ? "⏱ TIME!" : "✘ NOPE");
            mark.style.cssText = "font-size:42px;font-weight:900;color:" +
                (correct ? ACCENT : "#e8743b") + ";";
            const why = document.createElement("div");
            why.textContent = item.why;
            why.style.cssText = "font-size:19px;color:#9fb4d8;text-align:center;max-width:760px;";
            body.appendChild(mark); body.appendChild(why);
            window.setTimeout(next, 2100);
        };

        canBtn.onclick = () => answer(true);
        cantBtn.onclick = () => answer(false);
        row.appendChild(canBtn); row.appendChild(cantBtn);
        body.appendChild(prog); body.appendChild(claim);
        body.appendChild(clock); body.appendChild(row);

        timer = window.setInterval(() => {
            left--;
            clock.textContent = String(left);
            if (left <= 3) clock.style.color = "#ff5a5a";
            if (left <= 0) answer(null);
        }, 1000);
    };

    intro();
    return { el: root, done };
}

/* ────────────────────────────────────────────────────────────────────────
 *  Stage 3 — The Seven Activities (tap-match)
 * ──────────────────────────────────────────────────────────────────────── */
const ACTIVITIES: Array<[string, string]> = [
    ["Learning", "Obtaining and processing new information"],
    ["Reasoning", "Manipulating information in various ways"],
    ["Understanding", "Considering the result of information manipulation"],
    ["Grasping truths", "Determining the validity of the manipulated information"],
    ["Seeing relationships", "Divining how validated data interacts with other data"],
    ["Considering meanings", "Applying truths to particular situations"],
    ["Separating fact from belief", "Determining whether the data is supported by provable sources"],
];
const ACT_MAX_XP = 100;

function runSevenActivities(): { el: HTMLElement; done: Promise<StageResult> } {
    const { root, body, xpEl } = widgetShell("STAGE 3 · THE SEVEN ACTIVITIES", "0 XP");
    let resolveDone!: (r: StageResult) => void;
    const done = new Promise<StageResult>(res => { resolveDone = res; });

    let mistakes = 0, matched = 0;
    let selected: { name: string; el: HTMLElement } | null = null;

    const play = () => {
        body.innerHTML = "";
        body.style.justifyContent = "flex-start";
        const hint = document.createElement("div");
        hint.textContent = "Tap an activity, then tap its definition. Intelligence is made of these.";
        hint.style.cssText = "font-size:16px;color:#9fb4d8;";
        body.appendChild(hint);

        const grid = document.createElement("div");
        grid.style.cssText = "display:flex;gap:14px;width:100%;flex:1;";
        const left = document.createElement("div");
        const right = document.createElement("div");
        left.style.cssText = right.style.cssText =
            "flex:1;display:flex;flex-direction:column;gap:7px;";

        const shuffle = <T,>(a: T[]): T[] => a.map(v => [Math.random(), v] as const)
            .sort((x, y) => x[0] - y[0]).map(p => p[1]);

        shuffle(ACTIVITIES.map(a => a[0])).forEach(name => {
            const chip = document.createElement("div");
            chip.textContent = name;
            chip.dataset.name = name;
            chip.style.cssText =
                `border:2px solid ${ACCENT};border-radius:6px;padding:7px 10px;` +
                "font-size:15px;font-weight:700;cursor:pointer;text-align:center;" +
                "background:#0a1430;color:#dff4ef;";
            chip.onclick = () => {
                if (chip.dataset.locked) return;
                if (selected) selected.el.style.background = "#0a1430";
                selected = { name, el: chip };
                chip.style.background = "#1a4a40";
            };
            left.appendChild(chip);
        });

        shuffle(ACTIVITIES).forEach(([name, def]) => {
            const slot = document.createElement("div");
            slot.textContent = def;
            slot.style.cssText =
                "border:2px dashed #3a4a74;border-radius:6px;padding:7px 10px;" +
                "font-size:14px;cursor:pointer;color:#b8c8e8;line-height:1.3;";
            slot.onclick = () => {
                if (slot.dataset.locked || !selected) return;
                if (selected.name === name) {
                    slot.dataset.locked = "1";
                    selected.el.dataset.locked = "1";
                    slot.style.borderColor = ACCENT;
                    slot.style.color = ACCENT;
                    selected.el.style.opacity = "0.45";
                    selected.el.style.background = "#0a1430";
                    selected = null;
                    matched++;
                    xpEl.textContent = currentXp() + " XP";
                    if (matched === ACTIVITIES.length) finish();
                } else {
                    mistakes++;
                    slot.style.borderColor = "#ff5a5a";
                    window.setTimeout(() => { slot.style.borderColor = "#3a4a74"; }, 600);
                }
            };
            right.appendChild(slot);
        });

        grid.appendChild(left); grid.appendChild(right);
        body.appendChild(grid);
    };

    const currentXp = () =>
        Math.max(25, Math.round((ACT_MAX_XP - mistakes * 10) * (matched / ACTIVITIES.length)));

    const finish = () => {
        const earned = Math.max(25, ACT_MAX_XP - mistakes * 10);
        resultScreen(body,
            `${earned} XP`,
            mistakes === 0 ? "Flawless — all seven on the first pass!"
                : `All matched, ${mistakes} miss${mistakes > 1 ? "es" : ""} along the way`,
            () => resolveDone({
                xpEarned: earned, success: true, detail: { mistakes },
            }));
    };

    body.innerHTML = "";
    const p = document.createElement("div");
    p.innerHTML = "Chapter 1 breaks intelligence into <b>seven activities</b>.<br>" +
        "Match each one to what it actually means.";
    p.style.cssText = "font-size:22px;text-align:center;line-height:1.6;color:#c9d8ff;";
    const btn = bigButton("START ▶");
    btn.onclick = play;
    body.appendChild(p); body.appendChild(btn);

    return { el: root, done };
}

/* ────────────────────────────────────────────────────────────────────────
 *  Stage definitions
 * ──────────────────────────────────────────────────────────────────────── */
export function buildTrial1Stages(): StageDef[] {
    return [
        {
            id: "briefing", title: "The Question", maxXp: 50,
            run: async (ctx: StageContext): Promise<StageResult> => {
                ctx.panel.showIdle("TRIAL I — BRIEFING",
                    ["▶  Click the screen to play", "“What does it mean to be intelligent?”"]);
                await ctx.panel.playVideo(TRIAL1_VIDEO_URL);
                ctx.panel.showIdle("BRIEFING COMPLETE", ["+50 XP", "Stand by for Stage 2…"]);
                await new Promise(r => window.setTimeout(r, 2400));
                return { xpEarned: 50, success: true };
            },
        },
        {
            id: "human-or-machine", title: "Human or Machine?", maxXp: 125,
            run: async (ctx: StageContext): Promise<StageResult> => {
                const { el, done } = runHumanOrMachine();
                ctx.panel.showHtml(el, 960, 540);
                const result = await done;
                ctx.panel.clearHtml();
                return result;
            },
        },
        {
            id: "seven-activities", title: "The Seven Activities", maxXp: 100,
            run: async (ctx: StageContext): Promise<StageResult> => {
                const { el, done } = runSevenActivities();
                ctx.panel.showHtml(el, 960, 540);
                const result = await done;
                ctx.panel.clearHtml();
                return result;
            },
        },
    ];
}
