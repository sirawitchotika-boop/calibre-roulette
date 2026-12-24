export type SpinMode = 'dramatic' | 'quick';
export type CameraMode = '3d' | 'top';

export interface SlotItem {
  id: string;
  label: string;
  color: string;
}

export interface Preset {
  id: string;
  name: string;
  slots: SlotItem[];
  builtIn?: boolean;
}

export interface RollRecord {
  id: string;
  slotLabel: string;
  slotColor: string;
  slotIndex: number;
  slotCount: number;
  timestamp: number;
  mode: SpinMode;
}

export interface AppState {
  activePresetId: string;
  slots: SlotItem[];
  presets: Preset[];
  history: RollRecord[];
  mode: SpinMode;
  cameraMode: CameraMode;
  soundEnabled: boolean;
  hasSpunOnce: boolean;
  lastResult: {
    index: number;
    label: string;
    color: string;
  } | null;
}

export interface PinDefinition {
  angle: number;
  isBoundary: boolean;
}

export const PALETTE = {
  voidBackdrop: '#101216',
  slatePlinth: '#1B1E24',
  brushedTitanium: '#232730',
  obsidianRehaut: '#12151B',
  champagneGold: '#C9A86A',
  chamferGold: '#DFC286',
  rubyJewel: '#8B0E24',
  rubyEmissive: '#2A0209',
  bluedSteel: '#1B3B73',
  ivoryText: '#F5E8CE',
  studioVoid: '#2C3038',
} as const;

export const ENAMEL_PALETTE: readonly string[] = [
  '#6E1D24', // Oxblood Enamel
  '#163252', // Midnight Prussian
  '#154534', // British Racing Emerald
  '#3E2045', // Smoked Aubergine
  '#4C321E', // Deep Espresso Bronze
  '#1B434B', // Slate Petrol
  '#591B33', // Burgundy Plum
  '#262A33', // Charcoal Anthracite
] as const;

export const WHEEL_DIMENSIONS = {
  outerRadius: 2.65,
  knurlRadius: 2.63,
  rehautOuter: 2.34,
  rehautInner: 2.12,
  pinRadius: 2.15,
  sectorOuter: 2.10,
  sectorInner: 0.64,
  labelArcRadius: 1.42,
  coreRadius: 0.66,
  plinthY: -0.34,
  pawlPivotZ: -2.28,
  pawlPivotY: 0.26,
} as const;
