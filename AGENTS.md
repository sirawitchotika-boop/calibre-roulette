# AGENTS.md — CALIBRE III Engineering Rules

You are building **CALIBRE III**, a production-grade 3D Swiss Haute Horlogerie Roulette WebGL2 PWA for mobile-first Android usage.

## Non-Negotiable Execution Rules
1. **Follow `SPEC.md` literally.** Do not substitute colors, lighting rigs, or UI layouts with generic dark-mode defaults.
2. **Execute `TASKS.md` strictly phase by phase.** Run `npm run build` at the end of every phase and fix all TypeScript errors before moving on.
3. **Token efficiency:** Write complete, clean modular TypeScript files directly. Do not create bloated utility layers, unused abstractions, or speculative dependencies.
4. **Zero external runtime asset dependencies (except optional Google Fonts with instant fallback):** All PBR textures (guilloche normal/roughness/AO maps, brushed radial metal maps, arc typography textures, contact shadows) MUST be procedurally generated in-memory with deterministic math so the app works 100% offline once installed as a PWA.
5. **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, zero unhandled promise rejections. Cleanly dispose Three.js geometries, materials, and textures whenever slot counts or labels rebuild.

## Visual Anti-Slop Guardrails (Check Before Finishing)
- **NEVER** place history pills, badges, tooltips, or form cards over the 3D wheel or over the 12 o'clock escapement pawl.
- **NEVER** use bright plastic primary colors (`#ff0000`, `#00ff00`, `#0000ff`) or muddy default `RoomEnvironment` lighting.
- **NEVER** use `MeshPhysicalMaterial` real-time `transmission` passes (tanks mobile GPU FPS). Use our lightweight custom Fresnel specular sheen instead.
- **NEVER** leave text upside-down, clipped, or wildly mismatched in size across sectors.
- **NEVER** crop the outer bezel on narrow portrait mobile screens (e.g. 360x800, 390x844, 412x915).
- **ALWAYS** cap `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))` and implement the auto-FPS scaler defined in `SPEC.md`.

## Completion & Testing Handoff
- **NEVER** finish a push to `main` without checking the `Deploy CALIBRE III to GitHub Pages` workflow (`gh run list -L 3`) and returning the live test URL (`https://sirawitchotika-boop.github.io/calibre-roulette/`) plus a short, grouped Android phone test checklist (what to tap/gesture, expected result, and stop condition).
