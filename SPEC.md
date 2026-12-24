# SPEC.md — CALIBRE III (Production 3D Horological Roulette)

## 1. Product Goal & Core Defaults
- **Identity:** `CALIBRE III` — looks and feels like a bespoke $15,000 Swiss mechanical timepiece / Monte Carlo table instrument, engineered for fast daily use on Android smartphones.
- **Target Device:** Portrait Android smartphone (360x800 to 430x932 OLED, 60–120Hz), fully responsive on desktop as well.
- **Slot Architecture:** Dynamic **2 to 8 slots**, defaulting on first launch to a **3-slot (120°) horological layout** (`1`, `2`, `3`).
- **Saved Presets (`localStorage`):** Persist active slots, user presets (seed default presets: `Classic 1-2-3`, `Yes / No`, `Quick 4`), mode (`dramatic` | `quick`), sound toggle, camera mode (`3d` | `top`), and roll history (last 30 rolls).
- **Aesthetic Balance:** **70% dark luxury realism / 30% crisp daylight readability.** High specular contrast on metal edges, deep refined enamel dials, crisp legible gold/ivory typography with zero hazy glare washing out text.

---

## 2. Art Direction & Exact PBR Material Sheet

### 2.1 Color Palette
| Surface | Hex | Roughness | Metalness | Extra Physical Params |
| :--- | :--- | :--- | :--- | :--- |
| OLED Void Backdrop | `#060709` | — | — | CSS & scene clear color |
| Architectural Slate Plinth | `#0C0E13` | `0.86` | `0.08` | Subtle micro-grain bump + soft radial contact shadow |
| Smoked Brushed Titanium (Case/Bezel) | `#232730` | `0.28` | `0.94` | `anisotropy: 0.75`, radial brushed normal/roughness map |
| Dark Obsidian Rehaut Ring | `#12151B` | `0.38` | `0.78` | Crisp white/gold engraved minute tick texture |
| Satin Champagne Gold (Dividers, Pins, Pawl, Gear Rim) | `#C9A86A` | `0.22` | `0.98` | `anisotropy: 0.55` (never bright yellow `#FFD700`) |
| Polished Chamfer Accent Gold | `#DFC286` | `0.12` | `1.00` | Used on sharp bevel fillets & pin domes |
| Ruby Jewel Bearing (Pawl Pivot + Core Chatons) | `#8B0E24` | `0.08` | `0.10` | `clearcoat: 1.0`, `clearcoatRoughness: 0.04`, subtle emissive `#2A0209` |
| Blued Steel Screws (Movement Core) | `#1B3B73` | `0.18` | `0.95` | 6 micro slotted screws around center bridge |

### 2.2 Grand Feu Enamel Sector Palette (Up to 8 Slots)
Use deep, light-absorbing enamel shades so gold/champagne numerals pop sharply without plastic saturation. Assign cyclically by slot index:
1. **Oxblood Enamel:** `#6E1D24`
2. **Midnight Prussian:** `#163252`
3. **British Racing Emerald:** `#154534`
4. **Smoked Aubergine:** `#3E2045`
5. **Deep Espresso Bronze:** `#4C321E`
6. **Slate Petrol:** `#1B434B`
7. **Burgundy Plum:** `#591B33`
8. **Charcoal Anthracite:** `#262A33`

**Sector Material Spec (`MeshPhysicalMaterial`):**
- `metalness: 0.14`, `roughness: 1.0` (modulated by procedural Guilloche roughness map between `0.16` and `0.32`)
- `clearcoat: 0.32`, `clearcoatRoughness: 0.22` (controlled lacquer sheen — NOT a blurry mirror)
- Procedural **512px/1024px Guilloche Engine-Turned Normal + Roughness + Crevice AO map**: concentric sunburst waves + subtle darkening (`AO`) along the outer rim edge and divider seams so every sector looks recessed into metal walls.

---

## 3. Lighting & Rendering Pipeline (`src/engine/`)

### 3.1 Renderer (`renderer.ts`)
- WebGL2 context (`antialias: true`, `powerPreference: 'high-performance'`, `alpha: false`).
- `renderer.toneMapping = THREE.AgXToneMapping`
- `renderer.toneMappingExposure = 1.18`
- `renderer.outputColorSpace = THREE.SRGBColorSpace`
- `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))`
- **Post-Processing (`EffectComposer` from `three/examples/jsm/postprocessing/`):**
  - `RenderPass`
  - Selective `UnrealBloomPass` at half resolution: `threshold = 0.94`, `strength = 0.16`, `radius = 0.30` (ONLY brightest specular edges bloom; zero neon haze on text or enamel).
  - Final lightweight custom `ShaderPass` for:
    - Subtle radial vignette (`strength: 0.14`)
    - 1-bit blue-noise/hash dithering (`±1.5 / 255`) to completely eliminate dark OLED gradient banding.
  - `OutputPass` (for proper AgX output transform).

### 3.2 Natural Daylight Watch Boutique PMREM Lighting (`lighting.ts`)
**DO NOT use `RoomEnvironment`.** Build a custom studio `Scene` rendered via `PMREMGenerator.fromScene(envScene, 0.016)`:
- **Warm-neutral gallery room (`#2C3038`)** providing soft ambient daylight bounce so brushed titanium, gold, pawl, and open-heart gears gleam cleanly while enamel stays richly saturated.
- **Overhead Daylight Softbox:** Centered Gaussian-feathered plane (`16 x 12`) at `(0, 9.0, 0.2)`, color `#FFF8EE`, intensity `1.05`. Makes flat gold pawl and rhodium open-heart gears gleam in TOP view while controlled enamel clearcoat (`0.32 / 0.22`) keeps red/blue/green sectors richly saturated.
- **Cool Architectural Window (Left-Back):** Plane (`12.0 x 5.4`) at `(-9.6, 3.6, -5.4)`, color `#DCE8FF`, intensity `2.8`.
- **Warm Champagne Bounce Fill (Right):** Plane (`11.0 x 5.0`) at `(9.8, 3.3, 2.8)`, color `#FFEAD0`, intensity `2.3`.
- **Low Grazing Rim Accent:** Plane (`13.5 x 2.6`) at `(0, 1.3, 10.6)`, color `#D6E2F5`, intensity `1.35` for crisp coin-edge knurling highlights.
- **1 Compact Matte Black Negative-Fill Flag:** Plane (`4.2 x 3.2`, `#050608`) at `(5.4, 5.4, -3.6)` to keep luxury dark-to-bright contrast on polished gold and rhodium bevels.
- **Live Scene Lights (Balanced & Mobile-Cheap):**
  - `HemisphereLight` Sky/Ground Fill (sky `#F2F6FF`, ground `#4A433A`, intensity `0.42`) — lifts crevices naturally at zero GPU cost.
  - `DirectionalLight` Key (`#FFF7EC`, intensity `1.55`, pos `(6.0, 8.0, 4.2)`).
  - `DirectionalLight` Cool Rim (`#B8D2FF`, intensity `0.7`, pos `(-6.5, 5.2, -7.0)`).
  - `SpotLight` Winner Accent (`#FFE7B3`, intensity `0` while idle/spinning, smoothly animates to `1.35` focused cleanly on the winning sector arc after settle).
  - `PointLight` Macro Inspection (`#FFF2DF`, intensity `0` at `1.0x` to `0.45` at `3.0x+`, side-raking offset).

### 3.3 Camera & Mobile Auto-Framing (`camera.ts`)
- `PerspectiveCamera` with `fov = 34` (telephoto compression eliminates cheap wide-angle distortion).
- **Dynamic Viewport Framing Formula:**
  - Wheel outer radius `R = 2.65`.
  - Compute required camera distance dynamically on resize using both vertical FOV and horizontal FOV (`hFov = 2 * atan(tan(vFov / 2) * aspect)`), ensuring a **minimum 13% margin** around the outer bezel on both axes.
  - Account for top HUD (`56px`) and bottom dock (`116px`) by offsetting the `lookAt` Y/Z center slightly so the wheel sits optically centered in the open viewport cavity!
- **Two Camera Presets (Smooth critically damped lerp):**
  - `3d` (Default): Tilted hero angle (`~34°` elevation off horizontal, slight vertical bias so 12 o'clock escapement pawl is prominent and completely unobstructed).
  - `top`: Crisp overhead horological inspection view (`~84°` elevation).
- **Gyroscope Micro-Parallax (Mobile):** Subtle optional `DeviceOrientationEvent` listener (gracefully ignored if unavailable/denied) shifting camera position gently by max `±0.28` world units so metallic reflections shimmer organically as the phone tilts.

---

## 4. Multi-Layer Machined 3D Geometry (`src/wheel/`)

Total wheel outer radius `R = 2.65`. Build cleanly in 5 distinct Z-elevation layers (`Y` is up in Three.js):

1. **Layer 0 — Grounded Slate Plinth (`y = -0.34`):**
   - Large matte dark slate plane (`24 x 24`) with procedural fine stone bump + baked radial **Contact Shadow** (`CanvasTexture` alpha multiply) directly beneath the case so the wheel has unmistakable physical mass.
2. **Layer 1 — Stepped Machined Titanium Case (`y = -0.32` to `+0.22`):**
   - Outer case profile via `LatheGeometry` (96 radial segments) with sharp stepped chamfers, recessed flank groove, and top polished champagne-gold bezel fillet ring (`TorusGeometry` or profiled `LatheGeometry`).
   - **72-Tooth Coin-Edge Knurling:** `InstancedMesh` of 72 finely chamfered vertical flutes around the outer case wall (`radius = 2.63`).
   - **Angled Inner Rehaut Ring (`r = 2.12` to `2.34`):** Sloped 45° dark metallic chapter ring featuring 60 crisp minute hash marks + 12 longer gold baton indices (Canvas texture with bump).
3. **Layer 2 — Recessed Guilloche Enamel Dial & Beveled Dividers (`y = 0.00` to `+0.10`):**
   - Dynamic `N` sector wedges (`N = 2..8`, `r_inner = 0.64`, `r_outer = 2.10`), built cleanly as extruded/beveled pie meshes with subtle `0.015` bevels so light catches every sector edge.
   - **3D Tapered Gold Dividers (`N` count):** Machined triangular-profile ridge bars separating each sector cleanly from `r = 0.64` to `2.12`, rising to `y = 0.085`.
   - **Outer Escapement Pins (`N` or `2N` count?):** Place **one precision turned brass/gold escapement pin at every sector boundary** (`N` primary pins at `r = 2.15`, `y = 0.16`, tapered cap + collar) PLUS optional micro-index studs if `N <= 3`? **IMPORTANT FOR PHYSICS CLARITY:** Place **1 bold turned brass pin at each sector divider (`N` pins)** AND **sub-pins** (3 per sector when `N <= 3`, 2 per sector when `N = 4..5`, 1 per sector when `N >= 6`, total ~8–12 evenly spaced pins around the rim) so even a 3-slot wheel delivers crisp, satisfying mechanical ticking as it decelerates! Visually differentiate boundary pins (taller chamfered gold pins) from mid-sector escapement studs (lower smoked-gold micro-pins) so sector boundaries remain 100% unmistakable.
4. **Layer 3 — Open-Heart Mechanical Center Core (`r = 0.0` to `0.66`, `y = 0.02` to `+0.24`):**
   - Recessed dark metallic well (`r = 0.64`) with concentric Côtes de Genève / perlage texture.
   - **Counter-Rotating Mechanical Gear & Balance Wheel:** Custom `ExtrudeGeometry` toothed gold escapement gear (`24 teeth`) that rotates subtly in the opposite direction (geared at `-0.35x` wheel delta) during spins.
   - **Stepped Center Crown Cap:** Clickable knurled titanium + champagne gold center cap with a recessed ruby jewel chaton and 6 tiny blued-steel micro-screws around its bezel. Physically depresses (`-0.04` Y spring bounce) when tapped to spin.
5. **Layer 4 — Cantilevered 12 o'Clock Escapement Pawl (`z = -2.28`, `y = +0.26`):**
   - Fixed to the stationary outer case at exact 12 o'clock (`-Z` in Three.js world space).
   - Sculpted watch-hand / horological anchor bridge in brushed titanium & champagne gold, mounted on a visible **ruby jewel pivot bearing** with a gold retaining screw.
   - **Spring-Animated Tip:** Physically deflects (`±24°` around pivot Y-axis) when struck by passing rim pins, with damped spring return (`stiffness` + `damping`) so it flicks and settles crisply.
6. **Optional Sapphire Fresnel Rim Sheen (Zero-Cost Glass Illusion):**
   - Ultra-thin gently domed mesh (`SphereGeometry` cap) over the dial using a **custom lightweight `ShaderMaterial`** (`transparent: true`, `depthWrite: false`) that renders ONLY grazing-angle Fresnel rim highlights (`pow(1.0 - dot(N, V), 4.0) * 0.22`) plus a faint diagonal studio reflection streak that never obscures text clarity. **No `transmission` pass.**

---

## 5. Crisp Arc Typography Engine (`src/wheel/typography.ts`)

Fix every typography flaw from earlier prototypes:
- Render each sector's label onto a dedicated **high-DPI curved-arc CanvasTexture** (or crisp single-dial 2048px offscreen canvas regenerated only when slots/labels change) mapped cleanly onto the sector face, paired with a matching subtle **metallic bump/roughness mask** so letters look like applied satin-gold/champagne metal inlays.
- **Auto-Legibility & Curved Arc Layout:**
  - Follow a concentric arc at `r = 1.42` (dead center of the sector band `[0.64, 2.10]`).
  - Measure text angular width dynamically against `72%` of the sector's arc angle `(2*PI / N)` and scale font size smoothly between `minPx` and `maxPx` so `1`, `IDV`, `Roblx`, and `Dinner Spot` all look balanced and never clip or shrink needlessly.
  - Truncate gracefully with `…` only past 14 characters.
  - Typography styling: `Cinzel` (semi-bold) for short strings (≤ 4 chars / numbers), `Inter` (semi-bold, slight letter-spacing) for longer labels; crisp champagne-ivory fill (`#F5E8CE`) with a hairline dark engraved drop shadow (`rgba(0,0,0,0.65)`) for razor-sharp readability in daylight.
- **Winning Sector Highlight:** On settle, the winning sector subtly elevates (`+0.025` Y smooth spring) and its inlaid text + accent spotlight gently brighten while non-winning sectors subtly dim by 12%—making the outcome unmistakable in 100ms.

---

## 6. Rigid-Body Pin-Pawl Physics & Fair Randomness (`src/wheel/physics.ts`)

Replace fake canned easing with a genuine tactile physical simulation:
- **Fair Cryptographic Kick (`crypto.getRandomValues`):**
  - When spinning via button/crown tap, generate a cryptographically uniform initial angular velocity `omega0` within mode bounds (`dramatic`: `18..26 rad/s`, `quick`: `24..30 rad/s` with higher damping) plus micro-variation so landing angle is genuinely unbiased across all `N` sectors.
  - When spinning via **direct finger flick on the 3D canvas**, compute angular velocity directly from the pointer's tangential swipe speed around the wheel's projected screen center (clamped to safe min/max bounds, both clockwise and counter-clockwise supported!).
- **Fixed-Timestep Integration (`dt = 1/120s` accumulator):**
  - Viscous bearing friction (`-c_viscous * omega`) + constant dry Coulomb rolling friction (`-c_dry * sign(omega)`).
  - **Pin-to-Pawl Spring Potential:** Each escapement pin passing under the 12 o'clock pawl applies a realistic **spring-resistance torque pulse** (`tau_pin`) opposing motion as the pawl climbs the pin, followed by a crisp snap-over kick once past the pin apex!
  - **Near-Miss Tension:** At very low angular velocity (`|omega| < 1.2 rad/s`), a pin can genuinely push back, cause a dramatic half-second hesitation at the divider, and either crest over or roll gently backward into the preceding sector.
  - **Anti-Deadlock:** If the wheel miraculously balances within `±0.4°` of a divider apex with `|omega| < 0.05`, apply a tiny deterministic-free `crypto` micro-nudge (`±0.25 rad/s`) so it always resolves cleanly into a sector—never stuck on a line.
- **Deterministic Sector Resolution:** Compute the winning sector strictly from the final physical wheel angle relative to the 12 o'clock (`-Z`) pointer! Visual position and reported result can **never** desync.
- **Pawl Deflection & Pin Strike Events:** Emit an exact `onPinStrike(intensity, isBoundaryPin)` callback every time a pin snaps past the pawl tip—driving pawl animation, Web Audio foley, and Android haptic vibration in exact frame sync.

---

## 7. Layered Mechanical Audio & Android Haptics (`src/audio/foley.ts`)

Zero external `.mp3`/`.wav` files—pure sculpted Web Audio API initialized lazily on first user gesture:
1. **Escapement Click (on every `onPinStrike`):**
   - Layer A: Ultra-short filtered noise burst (`2.5ms`, highpass `2800Hz`, bandpass `4200Hz`) for the crisp ruby-on-brass impact transient.
   - Layer B: Dual short resonant metallic pings (`1850Hz` + `3120Hz`, exponential decay `28ms`) slightly pitch-shifted (`±6%`) by impact velocity and deeper/richer for primary boundary pins vs. micro-studs.
2. **Ceramic Bearing Whir (continuous during spin):**
   - Soft bandpass-filtered pink noise (`centerFreq` tracks `300Hz + |omega| * 45Hz`, low gain `<= 0.04`) that fades out smoothly as the wheel slows to a whisper.
3. **Minute-Repeater Settle Chime (on `onSpinComplete`):**
   - Warm, restrained horological two-note harmonic strike (`D5` + `A5` soft triangle/sine partials with `900ms` exponential decay) — classy, never arcade/slot-machine cheesy.
4. **Haptics (`navigator.vibrate`):**
   - Guarded safely for Android browsers: `vibrate(8)` on micro-pin strike, `vibrate(14)` on boundary pin strike, `vibrate([12, 45, 22])` on settle lock. Throttled to `>= 28ms` apart at high RPM so vibration never blurs into a buzz.

---

## 8. Zero-Overlap Mobile HUD & Slide-Up Sheets (`src/ui/`)

### 8.1 Strict Viewport Budget (390×844 Reference)
- **Top Hairline Header (`height: 48px`, `padding-top: env(safe-area-inset-top)`):**
  - Left: Minimal tracked wordmark `CALIBRE III` (Cinzel, `13px`, letter-spacing `0.24em`, muted champagne `#C9A86A`).
  - Right: 4 quiet circular `34px` hairline icon buttons (`rgba(255,255,255,0.08)` border, transparent fill):
    1. **History** (clock icon + subtle count dot)
    2. **Edit / Presets** (sliders icon)
    3. **Camera** (`3D` / `TOP` toggle)
    4. **Audio** (speaker mute/unmute)
- **Center 75%+ Canvas Zone:**
  - **100% CLEAR.** Zero pills, zero floating history chips, zero banners covering the wheel or the 12 o'clock pawl.
- **Bottom Tactile Dock (`padding-bottom: max(18px, env(safe-area-inset-bottom))`):**
  - Compact glass bar (`max-width: 380px`, centered, ultra-thin hairline border, subtle `backdrop-filter: blur(14px)`):
    - Left: Live **Result Display** (tiny muted label `RESULT` / `SPINNING` + crisp color dot + bold winning label in `#F5E8CE`).
    - Middle-Right: Compact **Speed Toggle** (`SLOW` / `FAST` hairline pill switching `dramatic` vs `quick`).
    - Far-Right: Tactile machined **`SPIN`** button (champagne-gold hairline accent, subtle press state; disabled cleanly while spinning—or tap again during spin in `quick` mode to brake gently).
  - Below dock (tiny `10px` muted hint that fades away permanently after the user's first spin): `Flick wheel or tap crown to spin`.

### 8.2 Slide-Up Glass Bottom Sheets (`sheets.ts`)
- **Edit & Presets Sheet:**
  - Preset bar at top: tap to switch saved presets (`Classic 1-2-3`, `Games`, `Yes / No`, plus `+ Save Current`).
  - Slot count stepper (`2` to `8` slots).
  - Clean list of slot inputs with enamel color swatch dot + text input (live updates 3D dial smoothly on blur/debounce without lagging).
  - Reset / Shuffle Slots quick action.
- **History Sheet:**
  - Clean reverse-chronological list of the last 30 rolls (timestamp, enamel swatch, label).
  - Compact distribution bar summary showing count & percentage per active slot.
  - `Clear History` button.

---

## 9. Mobile Performance & Auto-FPS Scaler (`src/engine/perf.ts`)
- Track rolling frame delta over 60 frames during active rendering.
- **Tier High (Default):** `dpr = min(window.devicePixelRatio, 2)`, selective half-res bloom enabled.
- **Tier Medium (Auto-fallback if avg FPS < 46 for 1.5s):** `dpr = min(window.devicePixelRatio, 1.5)`, keep bloom.
- **Tier Low (Auto-fallback if avg FPS < 38 for 1.5s):** `dpr = 1.25`, bypass `UnrealBloomPass` (render directly with AgX + dithering) to lock smooth 60 FPS on entry-level mobile GPUs.
- **Idle Power Saving:** When the wheel is completely still, camera lerp has converged, and no highlight animation is running, throttle rendering gracefully or pause post-processing ticks until pointer/gyro/UI activity resumes (saves phone battery & prevents heat).
