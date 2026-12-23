import {
  type AppState,
  type CameraMode,
  ENAMEL_PALETTE,
  type Preset,
  type RollRecord,
  type SlotItem,
  type SpinMode,
} from '../types.ts';

const STORAGE_KEY = 'calibre-iii-state-v1';
const MAX_HISTORY = 30;
const MIN_SLOTS = 2;
const MAX_SLOTS = 8;

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}

function makeSlots(labels: readonly string[]): SlotItem[] {
  return labels.map((label, i) => ({
    id: `slot-${i + 1}`,
    label,
    color: ENAMEL_PALETTE[i % ENAMEL_PALETTE.length],
  }));
}

export const BUILTIN_PRESETS: readonly Preset[] = [
  {
    id: 'preset-classic-3',
    name: 'Classic 1-2-3',
    builtIn: true,
    slots: makeSlots(['1', '2', '3']),
  },
  {
    id: 'preset-yes-no',
    name: 'Yes / No',
    builtIn: true,
    slots: makeSlots(['YES', 'NO']),
  },
  {
    id: 'preset-quick-4',
    name: 'Quick 4',
    builtIn: true,
    slots: makeSlots(['A', 'B', 'C', 'D']),
  },
  {
    id: 'preset-games',
    name: 'Games',
    builtIn: true,
    slots: makeSlots(['IDV', 'Roblox', 'TFT', 'Break']),
  },
];

function cloneSlots(slots: readonly SlotItem[]): SlotItem[] {
  return slots.map((s, i) => ({
    id: s.id || `slot-${i + 1}`,
    label: s.label,
    color: ENAMEL_PALETTE[i % ENAMEL_PALETTE.length],
  }));
}

function createDefaultState(): AppState {
  const defaultPreset = BUILTIN_PRESETS[0];
  return {
    activePresetId: defaultPreset.id,
    slots: cloneSlots(defaultPreset.slots),
    presets: BUILTIN_PRESETS.map((p) => ({
      ...p,
      slots: cloneSlots(p.slots),
    })),
    history: [],
    mode: 'dramatic',
    cameraMode: '3d',
    soundEnabled: true,
    hasSpunOnce: false,
    lastResult: null,
  };
}

function loadState(): AppState {
  const fallback = createDefaultState();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || !Array.isArray(parsed.slots) || parsed.slots.length < MIN_SLOTS) {
      return fallback;
    }

    const slots = parsed.slots
      .slice(0, MAX_SLOTS)
      .map((s, i) => ({
        id: typeof s?.id === 'string' ? s.id : `slot-${i + 1}`,
        label: typeof s?.label === 'string' && s.label.trim() ? s.label.slice(0, 18) : String(i + 1),
        color: ENAMEL_PALETTE[i % ENAMEL_PALETTE.length],
      }));

    const customPresets: Preset[] = Array.isArray(parsed.presets)
      ? parsed.presets
          .filter((p): p is Preset => Boolean(p && !p.builtIn && typeof p.name === 'string' && Array.isArray(p.slots) && p.slots.length >= MIN_SLOTS))
          .slice(0, 16)
          .map((p) => ({
            id: typeof p.id === 'string' ? p.id : makeId('preset'),
            name: p.name.slice(0, 24),
            builtIn: false,
            slots: cloneSlots(p.slots.slice(0, MAX_SLOTS)),
          }))
      : [];

    const mergedPresets: Preset[] = [
      ...BUILTIN_PRESETS.map((p) => ({ ...p, slots: cloneSlots(p.slots) })),
      ...customPresets,
    ];

    const history: RollRecord[] = Array.isArray(parsed.history)
      ? parsed.history
          .filter((r): r is RollRecord => Boolean(r && typeof r.slotLabel === 'string' && typeof r.timestamp === 'number'))
          .slice(0, MAX_HISTORY)
      : [];

    return {
      activePresetId: typeof parsed.activePresetId === 'string' ? parsed.activePresetId : fallback.activePresetId,
      slots,
      presets: mergedPresets,
      history,
      mode: parsed.mode === 'quick' ? 'quick' : 'dramatic',
      cameraMode: parsed.cameraMode === 'top' ? 'top' : '3d',
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      hasSpunOnce: Boolean(parsed.hasSpunOnce),
      lastResult:
        parsed.lastResult && typeof parsed.lastResult.label === 'string'
          ? {
              index: typeof parsed.lastResult.index === 'number' ? parsed.lastResult.index : 0,
              label: parsed.lastResult.label,
              color: typeof parsed.lastResult.color === 'string' ? parsed.lastResult.color : ENAMEL_PALETTE[0],
            }
          : null,
    };
  } catch {
    return fallback;
  }
}

export interface DistributionRow {
  label: string;
  color: string;
  count: number;
  pct: number;
}

type Listener = (state: AppState, reason: 'slots' | 'ui' | 'history' | 'camera' | 'audio' | 'mode') => void;

export class AppStore {
  private state: AppState;
  private listeners = new Set<Listener>();

  constructor() {
    this.state = loadState();
  }

  public getState(): AppState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(reason: 'slots' | 'ui' | 'history' | 'camera' | 'audio' | 'mode'): void {
    this.persist();
    for (const listener of this.listeners) {
      listener(this.state, reason);
    }
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      /* ignore quota / private mode errors */
    }
  }

  public setSlotCount(nextCount: number): void {
    const clamped = Math.max(MIN_SLOTS, Math.min(MAX_SLOTS, nextCount));
    if (clamped === this.state.slots.length) return;

    const slots = [...this.state.slots];
    if (clamped > slots.length) {
      while (slots.length < clamped) {
        const idx = slots.length;
        slots.push({
          id: `slot-${idx + 1}`,
          label: String(idx + 1),
          color: ENAMEL_PALETTE[idx % ENAMEL_PALETTE.length],
        });
      }
    } else {
      slots.length = clamped;
    }

    this.state = {
      ...this.state,
      activePresetId: '',
      slots: cloneSlots(slots),
      lastResult: null,
    };
    this.emit('slots');
  }

  public updateSlotLabel(index: number, label: string): void {
    if (index < 0 || index >= this.state.slots.length) return;
    const sanitized = label.slice(0, 18);
    if (this.state.slots[index].label === sanitized) return;
    const slots = this.state.slots.map((s, i) => (i === index ? { ...s, label: sanitized } : s));
    this.state = { ...this.state, activePresetId: '', slots };
    this.emit('slots');
  }

  public shuffleSlots(): void {
    const labels = this.state.slots.map((s) => s.label);
    const buf = new Uint32Array(labels.length);
    crypto.getRandomValues(buf);
    for (let i = labels.length - 1; i > 0; i--) {
      const j = buf[i] % (i + 1);
      [labels[i], labels[j]] = [labels[j], labels[i]];
    }
    this.state = {
      ...this.state,
      activePresetId: '',
      slots: cloneSlots(
        labels.map((label, i) => ({
          id: `slot-${i + 1}`,
          label,
          color: ENAMEL_PALETTE[i % ENAMEL_PALETTE.length],
        }))
      ),
      lastResult: null,
    };
    this.emit('slots');
  }

  public resetSlots(): void {
    const classic = BUILTIN_PRESETS[0];
    this.state = {
      ...this.state,
      activePresetId: classic.id,
      slots: cloneSlots(classic.slots),
      lastResult: null,
    };
    this.emit('slots');
  }

  public selectPreset(presetId: string): void {
    const preset = this.state.presets.find((p) => p.id === presetId);
    if (!preset) return;
    this.state = {
      ...this.state,
      activePresetId: preset.id,
      slots: cloneSlots(preset.slots),
      lastResult: null,
    };
    this.emit('slots');
  }

  public saveCurrentPreset(rawName: string): boolean {
    const name = rawName.trim().slice(0, 24);
    if (!name) return false;
    const newPreset: Preset = {
      id: makeId('preset'),
      name,
      builtIn: false,
      slots: cloneSlots(this.state.slots),
    };
    this.state = {
      ...this.state,
      activePresetId: newPreset.id,
      presets: [...this.state.presets, newPreset],
    };
    this.emit('ui');
    return true;
  }

  public deletePreset(presetId: string): void {
    const target = this.state.presets.find((p) => p.id === presetId);
    if (!target || target.builtIn) return;
    this.state = {
      ...this.state,
      activePresetId: this.state.activePresetId === presetId ? '' : this.state.activePresetId,
      presets: this.state.presets.filter((p) => p.id !== presetId),
    };
    this.emit('ui');
  }

  public setMode(mode: SpinMode): void {
    if (this.state.mode === mode) return;
    this.state = { ...this.state, mode };
    this.emit('mode');
  }

  public toggleCameraMode(): CameraMode {
    const next: CameraMode = this.state.cameraMode === '3d' ? 'top' : '3d';
    this.state = { ...this.state, cameraMode: next };
    this.emit('camera');
    return next;
  }

  public toggleSound(): boolean {
    const next = !this.state.soundEnabled;
    this.state = { ...this.state, soundEnabled: next };
    this.emit('audio');
    return next;
  }

  public markSpunOnce(): void {
    if (this.state.hasSpunOnce) return;
    this.state = { ...this.state, hasSpunOnce: true };
    this.emit('ui');
  }

  public recordRoll(slotIndex: number, mode: SpinMode): void {
    const slot = this.state.slots[slotIndex];
    if (!slot) return;
    const record: RollRecord = {
      id: makeId('roll'),
      slotLabel: slot.label.trim() || String(slotIndex + 1),
      slotColor: slot.color,
      slotIndex,
      slotCount: this.state.slots.length,
      timestamp: Date.now(),
      mode,
    };
    this.state = {
      ...this.state,
      hasSpunOnce: true,
      lastResult: {
        index: slotIndex,
        label: record.slotLabel,
        color: slot.color,
      },
      history: [record, ...this.state.history].slice(0, MAX_HISTORY),
    };
    this.emit('history');
  }

  public clearHistory(): void {
    if (this.state.history.length === 0) return;
    this.state = { ...this.state, history: [] };
    this.emit('history');
  }

  public getDistribution(): DistributionRow[] {
    const counts = new Map<string, number>();
    for (const r of this.state.history) {
      const key = r.slotLabel.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const total = this.state.history.length;
    return this.state.slots.map((slot) => {
      const label = slot.label.trim() || '—';
      const count = counts.get(label.toLowerCase()) ?? 0;
      return {
        label,
        color: slot.color,
        count,
        pct: total > 0 ? Math.round((count / total) * 100) : 0,
      };
    });
  }
}
