# Vircadia AI World — Codex Integration Handoff

This document describes the architecture of our Vircadia/Babylon.js immersive learning world so that Codex (working on the marble.ai / Babylon.js scene system) can integrate with it or exchange patterns bidirectionally.

> **Also see:** `lp-marble-claude-handoff.md` (Codex → Claude, marble worlds plugin design) and `xapi-claude-handoff.md` (Claude → Codex, existing xAPI implementation detail — answers the open questions at the bottom of the marble handoff). Both files live alongside this one in `C:\Users\leodc\OneDrive\Documents\CourseGen\`.

---

## 1. System overview

```
Browser (learner)
  └─ vrschool.online (WordPress / LearnPress course page)
       └─ <iframe> → world.vrschool.online  (Vircadia web client)
            └─ AIFoundationsController.vue   (Babylon.js world controller)
                 ├─ Asset manager API         (GLB / splat / SPZ assets from DB)
                 ├─ Stage engine              (challenge progression + XP)
                 ├─ MegaPanel                 (in-world screen: video / HTML / idle)
                 ├─ TouchManager              (avatar proximity interactions)
                 └─ xAPI proxy                (→ vrschool.online/wp-json/vircadia/v1/xapi)
                                                   └─ Veracity LRS  lrs.sejalsolutions.com
```

---

## 2. World client — `AIFoundationsController.vue`

Vue 3 SFC. Mounts a Babylon.js scene inside the Vircadia web client shell. All world logic (scene loading, avatar movement, challenge stages, xAPI emission) lives here.

### Key design choices

| Choice | Detail |
|---|---|
| Babylon.js version | Core + addons (`@babylonjs/addons/htmlMesh` for in-world interactive DOM) |
| Unit system | **1 Babylon unit = 1 real-world metre.** Avatar height 1.8 m, eye level 1.65 m. |
| GLB coordinate system | glTF right-handed +Y up +Z forward — Babylon AUTO mode handles conversion, never manually rotate a GLB |
| Floor collisions | `checkCollisions = true` + `moveWithCollision`. **Never** `PhysicsAggregate` on floor meshes — conflicts with Vircadia's internal Havok setup (turns meshes black) |
| Lighting | `HemisphericLight` (ambient) per scene; intensity / diffuse / groundColor are scene-specific |
| Asset loading | `fetchBlobUrl(key)` → REST call to asset manager → blob URL → `ImportMeshAsync` |

### Opening world selector

```typescript
const OPENING_WORLD: 'geonosis' | 'egypt' = 'egypt';
```

`'egypt'` loads the Ancient Egyptian Temple Complex (marble.ai, 12 MB optimised GLB). `'geonosis'` loads the Geonosis Arena (Sketchfab CC-BY).

### Egypt scene — scale notes

- Source: `Ancient Egyptian Temple Complex_texture_mesh.glb` (marble.ai photogrammetry, 148 MB raw → 12 MB after gltfpack -si 0.15 -sa + resize 2048 px)
- marble.ai exports in **metres** — `autoScale` is hardcoded `1.0` (not the cm-correction default of 0.01)
- `scaleMult` is calibrated after first load using the console log `[GLB Egypt AutoFloor] rawSpan=X`
- Auto-floor protocol: load at scale=1, measure `rawSpan`, compute `autoScale`, then shift `minY` to 0 so floor sits at Y=0

### Asset key in DB

Assets are stored in the PostgreSQL table `entity.entity_assets` keyed by `general__asset_file_name`. The Egypt GLB key is:

```
aifound.world.egypt.glb
```

Fetched at runtime via:
```typescript
const url = await fetchBlobUrl("aifound.world.egypt.glb");
```

### GLB upload pipeline (world server)

The asset manager `/cache` is a **tmpfs** — cannot be written from the host. Upload procedure:

```bash
# 1. SCP optimised GLB to the VM staging mount
scp -i cedge-key.pem egypt_temple_opt.glb \
  azureuser@20.118.210.51:/home/cedge/src/vircadia-world/server/service/api_rest_asset/volume/app/egypt_tmp.glb

# 2. docker exec cp from /app (bind-mounted) into /cache (tmpfs)
ssh azureuser@20.118.210.51 \
  "docker exec vircadia_world_api_rest_asset_manager cp /app/egypt_tmp.glb /cache/aifound.world.egypt.glb"

# 3. Insert DB row so the asset manager serves it (run once)
psql -U postgres -d vircadia -c "
  INSERT INTO entity.entity_assets (general__asset_file_name, general__asset_data)
  VALUES ('aifound.world.egypt.glb', pg_read_binary_file('/cache/aifound.world.egypt.glb'))
  ON CONFLICT (general__asset_file_name) DO UPDATE
    SET general__asset_data = EXCLUDED.general__asset_data;
"
```

---

## 3. xAPI emission

### Overview

All xAPI statements from the Vircadia world are emitted **server-side** to keep LRS credentials off the client. The flow:

```
Babylon.js controller
  sendStatement({ verb, object, sessionId })
    └─ POST vrschool.online/wp-json/vircadia/v1/xapi
         │  (cookie + X-WP-Nonce, logged-in learner)
         └─ wp mu-plugin builds full xAPI statement
              └─ POST lrs.sejalsolutions.com/vrschool/xapi/statements
                    (Basic Auth: LRS key+secret from wp-config SLS_LRS_MAP)
```

### Verb allow-list (enforced by proxy)

| Verb IRI | Use |
|---|---|
| `http://adlnet.gov/expapi/verbs/experienced` | Entered a world / watched a video |
| `http://adlnet.gov/expapi/verbs/interacted` | Widget interaction |
| `http://adlnet.gov/expapi/verbs/progressed` | Stage advance |
| `http://www.tincanapi.com/verbs/exited` | Left the world |

Assessment verbs (`answered`, `completed`, `passed`) are emitted directly from the SIERA `/assessment/evaluate` endpoint, not through this proxy.

### Actor identity

Actor is the logged-in WordPress user (LearnPress learner):
```json
{
  "objectType": "Agent",
  "name": "<WP display_name>",
  "account": {
    "homePage": "https://vrschool.online",
    "name": "<WP user_id>"
  }
}
```

### Object IDs

Must be `https://vrschool.online/...` — proxy enforces this with a regex guard:
```
^https://([\w-]+\.)*vrschool\.online/
```

Typical activity IDs:
```
https://vrschool.online/world/ai-foundations/opening
https://vrschool.online/world/ai-foundations/trial1/stage/briefing
https://vrschool.online/world/ai-foundations/trial1/stage/human-or-machine
```

### Nonce injection

The mu-plugin writes nonce + endpoint into the WP page that hosts the iframe:
```html
<script>
window.__wpNonce = "abc123";
window.__vircadiaXapiUrl = "https://vrschool.online/wp-json/vircadia/v1/xapi";
</script>
```

The Babylon.js controller reads these from `window` on init. If the world runs cross-subdomain (e.g., inside `world.vrschool.online`), the nonce must be passed as a URL param or `postMessage` due to cross-origin restrictions.

### Veracity LRS

- Base URL: `https://lrs.sejalsolutions.com`
- Store: `vrschool` (store path: `/vrschool/xapi`)
- Protocol: xAPI 1.0.3

---

## 4. Stage engine (`stage-engine.ts`)

Linear state machine for challenge progression.

```typescript
const engine = new StageEngine("trial1", STAGES, {
    onStageStart: (stage, i, total) => { /* update HUD */ },
    onStageComplete: (stage, result, totalXp) => { /* update XP bar */ },
    onTrialComplete: (total, max) => { /* unlock Trial II, gold ring */ },
    emitXapi: (verb, stage, result) => sendStatement({
        verb: `http://adlnet.gov/expapi/verbs/${verb}`,
        object: { id: `https://vrschool.online/world/ai-foundations/trial1/stage/${stage.id}` },
        result: result ? { score: { raw: result.xpEarned, max: stage.maxXp } } : undefined,
    }),
});
await engine.start(ctx);
```

Progress persists to `localStorage` under `aifound.trial.<trialId>` — page reloads resume mid-trial.

---

## 5. MegaPanel (`mega-panel.ts`)

In-world 80″ display (rendered at 4.8 m × 2.7 m for legibility at avatar viewing distance). Three modes:

| Mode | API | Use |
|---|---|---|
| **idle** | `panel.showIdle(title, lines)` | Attract screen between stages |
| **video** | `panel.playVideo(url)` | Stage 1 briefing video (returns Promise on end) |
| **html** | `panel.showHtml(element)` | Live DOM via `HtmlMesh` (Vue widgets, H5P iframes) |

`HtmlMesh` is from `@babylonjs/addons` — uses `isCanvasOverlay: true` mode which composites a real DOM element over the canvas. Works on desktop/mobile browsers. Known limitation: not available in WebXR.

---

## 6. TouchManager (`touch-manager.ts`)

Registers anchor points. On each frame tick (called from the Babylon.js render loop with the avatar XZ position):
- Finds the nearest registered touchable within range
- Renders a floating billboard prompt: `✋ E — <prompt text>`
- Activates on E-key press or mesh click (when in range)

Used for: station entry portals, exhibit plinths, physical challenge pads, the Chinese Room booth.

---

## 7. Challenge design — Trial I

See [CHALLENGE1-DESIGN.md](CHALLENGE1-DESIGN.md) for the full 10-stage "Turing Trials" design doc:
- 10 stages mixing video, widgets (Vue + H5P on MegaPanel), and physical (movement-based) challenges
- 1,000 XP total; 700+ unlocks Trial II
- All stages emit xAPI; assessment stages route through SIERA `/assessment/evaluate`
- Gold floor-ring on completion (persistent, stored in LRS via `result.score.scaled`)

---

## 8. Integration points for Codex's marble.ai / Babylon.js system

These are the seams where Codex's scene management can plug into or replace our patterns:

### A. Asset loading

Our `fetchBlobUrl(key)` abstracts the asset manager REST call. Codex can either:
- **Call the same endpoint** (`GET /api/v1/assets/<key>` on `world.vrschool.online`) using the same auth token, OR
- **Register new asset keys** in `entity.entity_assets` and load them through the same `fetchBlobUrl` path

### B. Scene selection / world switcher

`OPENING_WORLD` is a compile-time constant today. For the integration, this should become a runtime config passed from the parent WP page via `postMessage` or a URL param:

```typescript
// Replace this:
const OPENING_WORLD: 'geonosis' | 'egypt' = 'egypt';

// With something like:
const OPENING_WORLD = new URLSearchParams(location.search).get('world') ?? 'geonosis';
```

Codex scenes built in marble.ai would be added as new keys (e.g., `'marble_lab'`, `'marble_temple'`) to the same switch block that currently handles `'geonosis'` and `'egypt'`.

### C. xAPI from marble/Codex scenes

Any scene loaded inside this controller can call `sendStatement()` directly — no new proxy plumbing needed. Codex scenes should use the same verb allow-list and object-ID namespace (`https://vrschool.online/world/...`).

If Codex needs new verbs (e.g., `classified`, `sequenced`, `reflected` from the CHALLENGE1 design), those need to be added to the PHP allow-list in `vircadia-xapi-proxy.php`.

### D. Cross-subdomain nonce

If Codex's Babylon.js iframe runs on a different subdomain than `vrschool.online`, the `window.__wpNonce` written by the mu-plugin will be inaccessible due to `same-origin`. The fix is to pass it via `postMessage` from the parent page:

```javascript
// In the parent WP page (already logged in, has the nonce):
iframeEl.contentWindow.postMessage({ type: 'wp_nonce', nonce: window.__wpNonce, url: window.__vircadiaXapiUrl }, '*');

// In the Babylon.js controller:
window.addEventListener('message', e => {
    if (e.data?.type === 'wp_nonce') { wpNonce = e.data.nonce; xapiUrl = e.data.url; }
});
```

### E. SIERA integration (assessment + Socratic dialogue)

SIERA is a RAG chatbot that grades open-answer responses and conducts Socratic follow-ups. Its endpoint is separate from the xAPI proxy. For any Codex scene that includes a knowledge-check stage:

```
POST vrschool.online/wp-json/siera/v1/assessment/evaluate
Body: { question, answer, rubric, sessionId }
Response: { grade, feedback, followUp?, xapiStatementId }
```

The SIERA response already includes a persisted xAPI statement ID (SIERA emits directly to the LRS on the server side).

---

## 9. Open tasks (Codex can help)

| Task | Status | Notes |
|---|---|---|
| Upload optimised Egypt GLB to VM + wire into controller | Pending | File at `C:\Users\leodc\Downloads\egypt_temple_opt.glb` (12 MB), asset key `aifound.world.egypt.glb` |
| Calibrate `scaleMult` for Egypt GLB | Pending | Load with scaleMult=1.0, read console `[GLB Egypt AutoFloor] rawSpan=X`, then back-calc target ceiling height |
| Cross-subdomain nonce `postMessage` pattern | Design only | Needed when Codex iframe runs cross-origin |
| Stage 2 "Human or Machine?" Vue widget | Not started | Rapid-fire AI-CAN / AI-CAN'T widget, 12-second timer |
| Carry mechanics (orb → bin, Stage 7) | Not started | Parent mesh to avatar camera pattern in Babylon.js |
| New verb allow-list entries | Pending | `classified`, `sequenced`, `reflected` needed for Stages 6-9 |
| MegaPanel HtmlMesh device matrix test | Pending | Verify `isCanvasOverlay` on iOS Safari + Android Chrome |

---

## 10. Key contacts / repos

| Resource | Location |
|---|---|
| This repo | `github.com/leocunha/vircadia-ai-world` |
| sls-course-creator (LMS tooling) | `github.com/leocunha/sls-course-creator` |
| vrschool-deepspace (TT5 child theme) | `github.com/leocunha/vrschool-deepspace` |
| SIERA bot | `github.com/leocunha/siera-bot` |
| Vircadia web client (full codebase) | VM at `azureuser@20.118.210.51:/home/cedge/src/vircadia-world` |
| World controller (canonical source) | `client/web_babylon_js/src/user/ai-foundations/AIFoundationsController.vue` on the VM |
