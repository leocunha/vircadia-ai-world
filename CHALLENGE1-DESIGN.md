# THE TURING TRIALS — Trial I: "What Is AI?"
### Challenge 1 design · AI Foundations Arena · Chapter 1: Delving into What AI Means

---

## 1 · The MegaPanel (the "80-inch monitor")

Each workstation gains a **MegaPanel** — a large digital display rezzed beside the console:

| Property | Value |
|---|---|
| Screen size | 80″ diagonal 16:9 = **1.77 m × 1.00 m** physical equivalent; rendered at **2.4 m × 1.35 m** in-world (slightly over-life-size for legibility at 2–4 m viewing distance) |
| Mount | Dark bezel frame + twin floor stanchions, screen centre at 1.6 m (avatar eye level 1.65 m) |
| Idle mode | `DynamicTexture` attract-loop: challenge title + "Step into the ring" |
| Video mode | `VideoTexture` (Babylon core) — MP4/HLS straight from stream.sejal.org / media.sejal.org, spatial audio attached to the panel |
| Widget mode | **`HtmlMesh`** (`@babylonjs/addons`) — a live, fully interactive DOM surface in the 3D scene. Hosts our Vue xAPI widgets *and* H5P iframes. Mouse/touch passthrough works natively |
| Fallback | If HtmlMesh misbehaves on a device → "engage mode": camera dollies to the panel and a 2D Vue overlay with the same TV bezel takes over. Same widget code either way |

**Verified in this repo:** `@babylonjs/addons/htmlMesh` is installed; `VideoTexture` is in core; runtime GLB rez (`fetchBlobUrl` → `ImportMeshAsync`) is already used by the station loader.

## 2 · XP economy

| Rule | Value |
|---|---|
| Stage XP | 50–150 per stage (listed below), Trial I total = **1,000 XP** |
| Speed bonus | +10% if a timed stage is finished under par |
| Streak bonus | +25 XP per 3 consecutive first-try-correct answers |
| Persistence | XP emitted as xAPI `result.score.raw` per stage; running total in `localStorage` + LRS aggregation |
| Completion | 700+ XP unlocks Trial II (uses existing `prerequisites` machinery); 1,000 = **gold ring** (the station's floor ring turns gold permanently) |

Every stage emits xAPI through the controller's existing `sendStatement()`; assessment stages route through SIERA's `/assessment/evaluate` (real LRS emission already verified).

## 3 · The 10 Stages

| # | Stage | Modality | XP |
|---|---|---|---|
| 1 | **Briefing: The Question** | Video | 50 |
| 2 | **Human or Machine?** | Widget (custom Vue) | 100 |
| 3 | **The Seven Activities** | Widget (H5P drag-drop) | 100 |
| 4 | **Sense → Reason → Act** | PHYSICAL (pads) | 150 |
| 5 | **Gallery of Minds** | PHYSICAL (rezzed exhibits) | 150 |
| 6 | **The History Vault** | Widget (H5P timeline) | 75 |
| 7 | **Fact vs Belief Sorting Bay** | PHYSICAL (carry orbs) | 150 |
| 8 | **Rules vs Learning** | Widget (custom mini-sim) | 75 |
| 9 | **The Chinese Room** | PHYSICAL (rezzed booth) | 100 |
| 10 | **SIERA's Viva** | Boss (avatar oral exam) | 50 + bonus |

### Stage detail

**1 · Briefing: The Question** *(video, 90 s)*
The MegaPanel wakes: *"Before you can use a term in any meaningful way, you must define it…"* A fast-cut film asking what intelligence even is. Watching to the end (no skip first time) earns the XP. xAPI: `experienced`.

**2 · Human or Machine?** *(rapid-fire Vue widget)*
Ten statements flash on the panel ("composes a symphony from a text prompt", "explains *why* it felt sad yesterday", "finds a tumour in 10,000 X-rays"…). Player slams **AI CAN** / **AI CAN'T (yet)** buttons. 12-second shot clock per item, combo streaks. Directly attacks the chapter's core misconception: *AI simulates specific mental activities — it doesn't think like a human.* xAPI: `answered` per item.

**3 · The Seven Activities** *(H5P drag-and-drop on the panel)*
The chapter's seven intelligence activities — **learning, reasoning, understanding, grasping truths, seeing relationships, considering meanings, separating fact from belief** — appear as draggable chips to be matched to scrambled definitions. First H5P embed, proving the iframe path. xAPI from H5P's own emitter, proxied to the LRS.

**4 · Sense → Reason → Act** *(physical — first rez!)*
Three glowing floor pads materialise around the workstation: **SENSE · REASON · ACT**. The panel narrates scenarios ("A self-driving car's camera spots a shape on the road…") and the player must *run the AI loop* — stepping on the pads in the right order before the timer dies. Three rounds, increasing speed. Proximity detection = the same `horizontalDistance` tick already in the controller. xAPI: `performed`.

**5 · Gallery of Minds** *(physical — rezzed exhibition)*
Eight holographic plinths rez in an arc — one per Gardner intelligence from Table 1-1 (bodily-kinesthetic, creative, interpersonal, intrapersonal, linguistic, logical-mathematical, naturalist, visual-spatial), each with an icon and a 1–5 "AI simulation potential" meter. The panel asks three "walk-to" questions — *"Robotic surgery systems simulate which intelligence? GO!"* — and the player physically runs to and clicks the right plinth. xAPI: `answered`.

**6 · The History Vault** *(H5P timeline)*
Drag five events into order: Turing's Imitation Game (1950) → **Dartmouth Conference (1956 — the term "artificial intelligence" is coined)** → expert systems era → deep-learning breakthrough → generative AI. Reinforces the chapter's "Did You Know?" callout. xAPI: `sequenced`.

**7 · Fact vs Belief Sorting Bay** *(physical — carry mechanics)*
Eight floating orbs rez near the station, each carrying a billboarded statement ("This data came from a peer-reviewed sensor study" / "Everyone knows machines will outthink us by 2030"…). Two glowing bins rez: **FACT** and **BELIEF**. Click an orb to pick it up (parent to avatar), walk it to a bin, click to drop. Wrong bin = orb bounces back with a buzz. Embodies the chapter's *separating fact from belief* activity. xAPI: `classified` per orb.

**8 · Rules vs Learning** *(custom Vue mini-sim)*
Split-screen on the panel: the player writes three IF-THEN rules to sort alien crystals; then a tiny learning agent trains on the same task live and outperforms the brittle rules when a novel crystal appears. Two-question debrief locks in the chapter's rule-based vs learning-system distinction. xAPI: `interacted` + `answered`.

**9 · The Chinese Room** *(physical — rezzed structure, the set-piece)*
A small enclosed booth rezzes 10 m from the station. The player steps inside; the door seals. Symbols appear on an inner screen, and the player answers them *correctly* using only a lookup table on the wall — never understanding a single symbol. The door opens to the panel asking one question: **"You scored 100%. Did you understand the language? Does a machine?"** Searle's argument — *felt*, not described. xAPI: `experienced` + `reflected`.

**10 · SIERA's Viva** *(boss — oral examination)*
SIERA appears full-size **on the MegaPanel** (our TalkingHead avatar in an HtmlMesh — same build as the LearnPress widget) and conducts a three-question spoken viva: *"In your own words — what is artificial intelligence?"* Answers are typed (voice later) and graded live by `/assessment/evaluate` with Socratic follow-ups, each emitting real xAPI to the LRS. Pass → the floor ring flares **gold**, a particle burst fires, Trial I badge awarded, Trial II unlocks.

## 4 · What this exercises in Vircadia (the "limits" exploration)

| Capability | Stage(s) | Status |
|---|---|---|
| VideoTexture + spatial audio | 1 | Core Babylon — safe |
| Live HTML/H5P iframe in-scene (HtmlMesh) | 2, 3, 6, 8, 10 | Installed; needs a device matrix test (known: no WebXR, desktop/mobile browser fine) |
| Client-side rez of procedural meshes | 4, 7 | Trivial — same as workstation build |
| Client-side rez of GLB props from entity_assets | 5, 9 | Already proven by station loader |
| Pick/click interactions | 5, 7 | Babylon pointer events — safe |
| Carry mechanics (parent mesh to avatar) | 7 | New pattern — prototype early |
| Enclosed rezzed structure w/ collisions | 9 | checkCollisions pattern — safe |
| SIERA avatar inside HtmlMesh | 10 | New composition — prototype early |
| Per-stage xAPI + XP | all | Existing sendStatement + /assessment/evaluate |

**Two early prototypes recommended:** (a) HtmlMesh interaction quality on target devices, (b) orb-carry mechanic. Everything else is assembled from patterns already working in this codebase.

## 5 · Build order

1. **MegaPanel core** — panel mesh + mode switcher (idle / video / HtmlMesh) + engage-mode fallback
2. **Stage engine** — tiny state machine in the controller: `stages[]`, advance/retry, XP ledger, xAPI per transition
3. Stages 1–3 (video + two widgets) → first playable
4. Stages 4–5 (pads + gallery rez) → first physical play
5. Stages 6–8, then 9 (booth), then 10 (SIERA viva)
6. Gold-ring persistence + Trial II unlock
