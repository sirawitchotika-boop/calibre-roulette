import { type MacroTarget } from '../engine/camera.ts';
import { type AppState, type SpinMode } from '../types.ts';

export interface HudCallbacks {
  onOpenHistory: () => void;
  onOpenEdit: () => void;
  onToggleCamera: () => void;
  onToggleAudio: () => void;
  onToggleSpeed: () => void;
  onSpinClick: () => void;
  onFocusMacro: (target: MacroTarget) => void;
}

const ICON_HISTORY = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
const ICON_SLIDERS = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></svg>`;
const ICON_AUDIO_ON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 6a9 9 0 0 1 0 12"/></svg>`;
const ICON_AUDIO_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>`;

export class CalibreHud {
  private readonly root: HTMLElement;
  private readonly countDot: HTMLSpanElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly macroBar: HTMLDivElement;
  private readonly macroCoreBtn: HTMLButtonElement;
  private readonly macroPawlBtn: HTMLButtonElement;
  private readonly macroResetBtn: HTMLButtonElement;
  private readonly resultKicker: HTMLSpanElement;
  private readonly resultDot: HTMLSpanElement;
  private readonly resultLabel: HTMLSpanElement;
  private readonly speedBtn: HTMLButtonElement;
  private readonly spinBtn: HTMLButtonElement;
  private readonly hintLine: HTMLDivElement;
  private lastMacroVisible = false;
  private lastHudDimmed = false;
  private lastMacroPreset: Exclude<MacroTarget, 'reset'> | null = null;

  constructor(container: HTMLElement, callbacks: HudCallbacks) {
    this.root = container;

    // ── Top Hairline Header (48px) ──
    const top = document.createElement('header');
    top.className = 'hud-top';

    const brand = document.createElement('div');
    brand.className = 'brand-mark';
    brand.textContent = 'CALIBRE III';

    const actions = document.createElement('nav');
    actions.className = 'hud-actions';
    actions.setAttribute('aria-label', 'Controls');

    const historyBtn = document.createElement('button');
    historyBtn.type = 'button';
    historyBtn.className = 'icon-btn';
    historyBtn.setAttribute('aria-label', 'Roll history');
    historyBtn.innerHTML = ICON_HISTORY;
    this.countDot = document.createElement('span');
    this.countDot.className = 'count-dot';
    historyBtn.appendChild(this.countDot);
    historyBtn.addEventListener('click', callbacks.onOpenHistory);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'icon-btn';
    editBtn.setAttribute('aria-label', 'Edit slots and presets');
    editBtn.innerHTML = ICON_SLIDERS;
    editBtn.addEventListener('click', callbacks.onOpenEdit);

    this.camBtn = document.createElement('button');
    this.camBtn.type = 'button';
    this.camBtn.className = 'icon-btn';
    this.camBtn.setAttribute('aria-label', 'Toggle camera view');
    this.camBtn.addEventListener('click', callbacks.onToggleCamera);

    this.audioBtn = document.createElement('button');
    this.audioBtn.type = 'button';
    this.audioBtn.className = 'icon-btn';
    this.audioBtn.setAttribute('aria-label', 'Toggle sound');
    this.audioBtn.addEventListener('click', callbacks.onToggleAudio);

    actions.append(historyBtn, editBtn, this.camBtn, this.audioBtn);
    top.append(brand, actions);

    // ── Macro Quick-Focus Pill Bar (hidden at 1.0x / yaw 0, appears during inspection) ──
    this.macroBar = document.createElement('div');
    this.macroBar.className = 'macro-bar';
    this.macroBar.setAttribute('role', 'toolbar');
    this.macroBar.setAttribute('aria-label', 'Macro focus presets');

    this.macroCoreBtn = document.createElement('button');
    this.macroCoreBtn.type = 'button';
    this.macroCoreBtn.className = 'macro-pill';
    this.macroCoreBtn.textContent = 'CORE';
    this.macroCoreBtn.setAttribute('aria-label', 'Focus open-heart calibre');
    this.macroCoreBtn.addEventListener('click', () => callbacks.onFocusMacro('core'));

    this.macroPawlBtn = document.createElement('button');
    this.macroPawlBtn.type = 'button';
    this.macroPawlBtn.className = 'macro-pill';
    this.macroPawlBtn.textContent = 'PAWL';
    this.macroPawlBtn.setAttribute('aria-label', 'Focus 12 o clock escapement');
    this.macroPawlBtn.addEventListener('click', () => callbacks.onFocusMacro('pawl'));

    const sep = document.createElement('span');
    sep.className = 'macro-sep';
    sep.setAttribute('aria-hidden', 'true');

    this.macroResetBtn = document.createElement('button');
    this.macroResetBtn.type = 'button';
    this.macroResetBtn.className = 'macro-pill';
    this.macroResetBtn.textContent = '1x';
    this.macroResetBtn.setAttribute('aria-label', 'Reset zoom to full view');
    this.macroResetBtn.addEventListener('click', () => callbacks.onFocusMacro('reset'));

    this.macroBar.append(this.macroCoreBtn, this.macroPawlBtn, sep, this.macroResetBtn);

    // ── Bottom Tactile Dock ──
    const bottom = document.createElement('footer');
    bottom.className = 'hud-bottom';

    const dock = document.createElement('div');
    dock.className = 'dock';

    const readout = document.createElement('div');
    readout.className = 'result-readout';

    this.resultKicker = document.createElement('span');
    this.resultKicker.className = 'result-kicker';
    this.resultKicker.textContent = 'READY';

    const valueRow = document.createElement('div');
    valueRow.className = 'result-value-row';

    this.resultDot = document.createElement('span');
    this.resultDot.className = 'result-dot';

    this.resultLabel = document.createElement('span');
    this.resultLabel.className = 'result-label is-idle';
    this.resultLabel.textContent = 'Tap to spin';

    valueRow.append(this.resultDot, this.resultLabel);
    readout.append(this.resultKicker, valueRow);

    this.speedBtn = document.createElement('button');
    this.speedBtn.type = 'button';
    this.speedBtn.className = 'speed-pill';
    this.speedBtn.setAttribute('aria-label', 'Toggle spin speed');
    this.speedBtn.addEventListener('click', callbacks.onToggleSpeed);

    this.spinBtn = document.createElement('button');
    this.spinBtn.type = 'button';
    this.spinBtn.className = 'spin-btn';
    this.spinBtn.textContent = 'SPIN';
    this.spinBtn.addEventListener('click', callbacks.onSpinClick);

    dock.append(readout, this.speedBtn, this.spinBtn);

    this.hintLine = document.createElement('div');
    this.hintLine.className = 'hint-line';
    this.hintLine.textContent = 'Flick wheel or tap crown to spin';

    bottom.append(dock, this.hintLine);

    this.root.append(top, this.macroBar, bottom);
  }

  public setMacroState(
    zoomFactor: number,
    activePreset: Exclude<MacroTarget, 'reset'> | null,
    orbitYaw = 0
  ): void {
    const barVisible = zoomFactor > 1.2 || Math.abs(orbitYaw) > 0.15;
    if (barVisible !== this.lastMacroVisible) {
      this.lastMacroVisible = barVisible;
      this.macroBar.classList.toggle('is-visible', barVisible);
    }
    const hudDimmed = zoomFactor > 1.2;
    if (hudDimmed !== this.lastHudDimmed) {
      this.lastHudDimmed = hudDimmed;
      this.root.classList.toggle('is-macro-active', hudDimmed);
    }
    if (activePreset !== this.lastMacroPreset) {
      this.lastMacroPreset = activePreset;
      this.macroCoreBtn.classList.toggle('is-active', activePreset === 'core');
      this.macroPawlBtn.classList.toggle('is-active', activePreset === 'pawl');
    }
  }

  public update(state: AppState, spinning: boolean): void {
    // History dot
    this.countDot.classList.toggle('is-visible', state.history.length > 0);

    // Camera toggle label
    const isTop = state.cameraMode === 'top';
    this.camBtn.innerHTML = `<span class="cam-badge">${isTop ? 'TOP' : '3D'}</span>`;
    this.camBtn.classList.toggle('is-active', isTop);

    // Audio toggle icon
    this.audioBtn.innerHTML = state.soundEnabled ? ICON_AUDIO_ON : ICON_AUDIO_OFF;
    this.audioBtn.classList.toggle('is-active', state.soundEnabled);
    this.audioBtn.setAttribute('aria-pressed', String(state.soundEnabled));

    // Speed toggle pill
    const isFast: boolean = (state.mode as SpinMode) === 'quick';
    this.speedBtn.textContent = isFast ? 'FAST' : 'SLOW';
    this.speedBtn.classList.toggle('is-fast', isFast);

    // Result readout & Spin button
    if (spinning) {
      this.resultKicker.textContent = 'SPINNING';
      this.resultDot.style.background = 'rgba(201, 168, 106, 0.55)';
      this.resultLabel.textContent = 'Escapement running…';
      this.resultLabel.classList.add('is-idle');

      if (isFast) {
        this.spinBtn.disabled = false;
        this.spinBtn.textContent = 'STOP';
      } else {
        this.spinBtn.disabled = true;
        this.spinBtn.textContent = 'SPIN';
      }
    } else if (state.lastResult) {
      this.resultKicker.textContent = 'RESULT';
      this.resultDot.style.background = state.lastResult.color;
      this.resultDot.style.boxShadow = `0 0 8px ${state.lastResult.color}`;
      this.resultLabel.textContent = state.lastResult.label;
      this.resultLabel.classList.remove('is-idle');
      this.spinBtn.disabled = false;
      this.spinBtn.textContent = 'SPIN';
    } else {
      this.resultKicker.textContent = 'READY';
      this.resultDot.style.background = state.slots[0]?.color ?? 'rgba(255,255,255,0.2)';
      this.resultDot.style.boxShadow = 'none';
      this.resultLabel.textContent = `${state.slots.length} slots ready`;
      this.resultLabel.classList.add('is-idle');
      this.spinBtn.disabled = false;
      this.spinBtn.textContent = 'SPIN';
    }

    this.hintLine.classList.toggle('is-hidden', state.hasSpunOnce);
  }
}
