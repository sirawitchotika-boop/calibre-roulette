# TASKS.md — End-to-End Execution Runbook (Antigravity / Helium High)

Execute these phases **in exact order**. Do not skip gates. Keep each phase focused and token-efficient.

---

## Phase 0: Repository Setup & GitHub Pages Bootstrap
**Goal:** Establish a clean Git repository, install dependencies, and prepare GitHub Pages CI/CD.

1. Run `npm install` and confirm `package.json` dependencies (`three`, `@types/three`, `vite`, `typescript`) install cleanly.
2. Initialize Git if not already initialized (`git init -b main`).
3. **GitHub Repo Creation Check:**
   - Check if GitHub CLI is authenticated: `gh auth status`.
   - **If authenticated:**
     - Create public repository `calibre-roulette` under the authenticated user (GitHub Pages on free accounts requires a **public** repo):
       `gh repo create calibre-roulette --public --source=. --remote=origin`
     - Do not push yet until Phase 1–3 build cleanly, OR push initial scaffold commit if preferred.
   - **If `gh` is NOT available or NOT authenticated:**
     - Do **NOT** burn tokens troubleshooting GitHub login.
     - Keep developing cleanly in the local git repo and note in the final Phase 4 report the exact 3 commands / GitHub Mobile steps to push to `https://github.com/sirawitchotika-boop/calibre-roulette` and enable Pages (`Settings -> Pages -> Source: GitHub Actions`).
4. Create placeholder `src/main.ts` only if needed to verify `npm run build` works, or proceed directly into Phase 1.

---

## Phase 1: 3D Rendering Engine, Studio PMREM & Machined Wheel
**Goal:** Deliver a jaw-dropping static 3D horological wheel framed perfectly on vertical mobile screens.

Create these files strictly following `SPEC.md` Sections 2, 3, and 4:
- `src/types.ts` — Shared interfaces (`SlotItem`, `Preset`, `RollRecord`, `AppState`, `SpinMode`, `CameraMode`).
- `src/engine/renderer.ts` — WebGL2 renderer, `AgXToneMapping`, half-res `UnrealBloomPass`, vignette + OLED dithering pass, `OutputPass`, resize handler, and `src/engine/perf.ts` auto-FPS scaler.
- `src/engine/lighting.ts` — Custom high-contrast studio PMREM light-box with negative-fill black flags + raking directional key/rim + dynamic winner spotlight (NO `RoomEnvironment`).
- `src/engine/camera.ts` — Telephoto `fov = 34` camera, vertical/horizontal auto-framing math accounting for top/bottom HUD clearances, smooth `3d`/`top` transitions, and subtle mobile gyro parallax.
- `src/wheel/materials.ts` — Procedural generators for radial brushed titanium normal/roughness maps, guilloche engine-turned enamel normal/roughness/AO maps, rehaut 60-tick ring texture, slate plinth grain + contact shadow, and lightweight custom Fresnel sapphire sheen shader.
- `src/wheel/geometry.ts` — 5-layer machined 3D wheel assembly (plinth, stepped `LatheGeometry` titanium case, 72-tooth `InstancedMesh` coin-edge knurling, sloped rehaut, dynamic `N`-sector beveled enamel wedges, tapered gold dividers, primary + sub escapement pins, counter-rotating open-heart gear core + clickable ruby crown + 6 blued screws, cantilevered 12 o'clock ruby-bearing escapement pawl, and Fresnel sapphire cap). Clean `rebuildSectors(slots)` method that disposes old GPU resources without leaks.

**Phase 1 Verification Gate:**
- Run `npm run typecheck && npm run build`. Zero errors, zero warnings.
- Commit: `git add -A && git commit -m "feat: phase 1 3d horological engine and machined wheel"`

---

## Phase 2: Rigid-Body Pin-Pawl Physics, Arc Typography & Foley Audio
**Goal:** Make the wheel feel physically weighted, razor-sharp to read, and deeply tactile.

Create/wire these files strictly following `SPEC.md` Sections 5, 6, and 7:
- `src/wheel/typography.ts` — High-DPI curved arc-aligned label renderer with dynamic font auto-scaling, daylight-crisp `#F5E8CE` metallic inlay + subtle bump mask, and clean non-inverted orientation rules.
- `src/wheel/physics.ts` — Fixed-timestep (`1/120s`) rigid-body wheel physics with `crypto.getRandomValues` impulse randomness, viscous + Coulomb drag, physical pin-to-pawl spring torque resistance (real near-miss hesitation & fallback), anti-deadlock micro-nudge, `dramatic`/`quick` mode profiles, spring-animated pawl deflection angle, and exact `onPinStrike` + `onSpinComplete` callbacks.
- `src/wheel/interaction.ts` — Direct touch/pointer flick-to-spin on the 3D wheel (calculating real tangential angular velocity around screen-projected hub), raycasted center crown tap with spring press animation, and `Space` keyboard shortcut.
- `src/audio/foley.ts` — Procedural Web Audio synthesizer (two-layer ruby-on-brass escapement click, RPM-tracked ceramic bearing whir, warm two-note minute-repeater chime) + throttled Android `navigator.vibrate()` haptics.

**Phase 2 Verification Gate:**
- Verify winning sector index always matches the exact sector visually resting under the 12 o'clock (`-Z`) pawl.
- Run `npm run typecheck && npm run build`. Zero errors.
- Commit: `git add -A && git commit -m "feat: phase 2 rigid-body physics, arc typography, and foley"`

---

## Phase 3: Zero-Overlap Mobile HUD, Slide-Up Sheets & State Persistence
**Goal:** Deliver an ultra-minimal, luxury Swiss HUD that leaves 75%+ of the viewport pure 3D.

Create/wire these files strictly following `SPEC.md` Section 8:
- `src/state/store.ts` — Reactive `localStorage` state store for slots (2–8), presets (`Classic 1-2-3`, `Yes / No`, `Games`, custom saved presets), roll history (last 30 + distribution stats), audio mute, speed mode, and camera mode.
- `src/styles/main.css` — Hairline Swiss luxury dark styling (`#060709`, `rgba(255,255,255,0.08)` borders, safe-area insets, smooth bottom-sheet spring transitions, zero text-selection/callout bounce on touch).
- `src/ui/hud.ts` — Slim 48px top bar (`CALIBRE III` + History / Edit / Camera / Audio icon toggles) and compact bottom dock (live Result readout, `SLOW`/`FAST` toggle, machined `SPIN` trigger). Strictly ZERO floating elements over the 12 o'clock pawl.
- `src/ui/sheets.ts` — Slide-up glass bottom sheets for **Edit & Presets** (2–8 slot stepper, color dots, live label editing, save/load/delete presets) and **History** (last 30 rolls + distribution bars + clear).
- `src/main.ts` — Wire engine, wheel, physics, interaction, audio, auto-FPS scaler, idle power throttle, and HUD cleanly with proper lifecycle cleanup.

**Phase 3 Verification Gate:**
- Double-check all rules in `AGENTS.md` (especially zero overlap at 12 o'clock on 390×844 portrait).
- Run `npm run typecheck && npm run build`. Zero errors.
- Commit: `git add -A && git commit -m "feat: phase 3 zero-overlap mobile hud, presets, and pwa"`

---

## Phase 4: Production Push, GitHub Pages Deploy & Handoff Summary
1. Verify `.github/workflows/deploy.yml` exists and `dist/` builds cleanly (`npm run build`).
2. If `origin` remote is configured and authenticated:
   - Push `main`: `git push -u origin main`.
   - Enable GitHub Pages via workflow if not yet enabled (`gh api -X POST repos/:owner/:repo/pages -f build_type=workflow` or note if already active).
   - Wait briefly or provide the Actions workflow URL and live GitHub Pages URL (`https://<owner>.github.io/calibre-roulette/`).
3. Output a concise final summary for Boss:
   - Live URL (or 3-step push command if sandbox had no GitHub auth)
   - Bundle size of `dist/`
   - Any runtime caveats or next tuning levers.
