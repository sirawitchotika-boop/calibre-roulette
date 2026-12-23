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
  voidBackdrop: '#060709',
  slatePlinth: '#0C0E13',
  brushedTitanium: '#232730',
  obsidianRehaut: '#12151B',
  champagneGold: '#C9A86A',
  chamferGold: '#DFC286',
  rubyJewel: '#8B0E24',
  rubyEmissive: '#2A0209',
  bluedSteel: '#1B3B73',
  ivoryText: '#F5E8CE',
  studioVoid: '#030406',
} as const;

export const ENAMEL_PALETTE: readonly string[] = [
  '#560711', // Deep Oxblood Enamel
  '#071D42', // Royal Midnight Prussian
  '#063321', // Deep British Racing Emerald
  '#2E0B38', // Imperial Aubergine
  '#3B1D0A', // Roasted Espresso Bronze
  '#082E38', // Abyssal Petrol
  '#4A0922', // Grand Feu Burgundy
  '#171B24', // Obsidian Anthracite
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
