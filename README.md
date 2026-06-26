# vircadia-ai-world

Vircadia-based immersive learning world for the **AI Foundations** course on [vrschool.online](https://vrschool.online).

Built with [Vircadia](https://vircadia.com) (web client) + [Babylon.js](https://babylonjs.com) for 3D rendering, integrated with a WordPress/LearnPress LMS and a Veracity xAPI LRS.

---

## Repository structure

```
world-client/
  AIFoundationsController.vue   # Main Babylon.js world controller (Vue SFC)
  stage-engine.ts               # Linear challenge stage state-machine + XP ledger
  mega-panel.ts                 # In-world 80″ MegaPanel (idle/video/HtmlMesh modes)
  touch-manager.ts              # Avatar proximity interaction system (E-key + click)
  ai-museum.ts                  # Museum/gallery scene logic
  trial1.ts                     # Trial I implementation stub

wp-xapi-proxy/
  vircadia-xapi-proxy.php       # WordPress mu-plugin: REST xAPI proxy to Veracity LRS

CHALLENGE1-DESIGN.md            # "Turing Trials — Trial I: What Is AI?" full design doc
VIRCADIA-CODEX-HANDOFF.md       # Integration handoff for Codex (marble.ai / Babylon.js)
```

---

## Live deployment

| Layer | URL / location |
|---|---|
| World web client | `world.vrschool.online` (Docker, Vircadia web) |
| Asset manager (GLBs) | `vircadia_world_api_rest_asset_manager` Docker container, `/cache` tmpfs |
| WordPress + LearnPress | `vrschool.online` (blog 2, WP multisite) |
| xAPI proxy endpoint | `POST vrschool.online/wp-json/vircadia/v1/xapi` |
| Veracity LRS | `lrs.sejalsolutions.com` → `vrschool` store |

---

## Codex integration

See **[VIRCADIA-CODEX-HANDOFF.md](VIRCADIA-CODEX-HANDOFF.md)** for a full breakdown of the architecture, asset pipeline, xAPI flow, and integration points for the marble.ai / Babylon.js scene system.
