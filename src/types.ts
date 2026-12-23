export type ThemeId =
  | 'classic'
  | 'dark'
  | 'pea'
  | 'paper'
  | 'amber'
  | 'backlight'
  | 'terminal'
  | 'ice';

export type ScreenFilter = 'natural' | 'gba-lcd' | 'sage' | 'paper' | 'contrast';
export type ScaleMode = 'fit' | 'integer' | 'fill';
export type TabId = 'play' | 'library' | 'saves' | 'settings';
export type LibraryFilter = 'all' | 'favorites' | 'recent';

export type GbaButtonName =
  | 'A'
  | 'B'
  | 'Select'
  | 'Start'
  | 'Right'
  | 'Left'
  | 'Up'
  | 'Down'
  | 'R'
  | 'L';

/** Numeric bit indices matching @gba-kit/gba-emulator GbaButton const enum */
export const GBA_BTN: Record<GbaButtonName, number> = {
  A: 0,
  B: 1,
  Select: 2,
  Start: 3,
  Right: 4,
  Left: 5,
  Up: 6,
  Down: 7,
  R: 8,
  L: 9,
};

export interface KeyBindings {
  A: string;
  B: string;
  L: string;
  R: string;
  Start: string;
  Select: string;
  Up: string;
  Down: string;
  Left: string;
  Right: string;
  FastForward: string;
  Rewind: string;
  QuickSave: string;
  QuickLoad: string;
  Pause: string;
}

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  A: 'KeyZ',
  B: 'KeyX',
  L: 'KeyA',
  R: 'KeyS',
  Start: 'Enter',
  Select: 'ShiftRight',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  FastForward: 'Tab',
  Rewind: 'Backspace',
  QuickSave: 'F5',
  QuickLoad: 'F8',
  Pause: 'KeyP',
};

export interface EmulatorSettings {
  theme: ThemeId;
  tint: number; // -30 to +30 deg hue/warmth shift
  contrast: number; // 85 to 125 %
  speedMultiplier: number; // 0.5, 1, 1.5, 2, 3, 4, 8
  frameSkip: number; // 0..3 when fast-forwarding
  lcdGrid: boolean;
  scanlines: boolean;
  screenFilter: ScreenFilter;
  scaleMode: ScaleMode;
  showKeypad: boolean;
  autoMuteFF: boolean;
  rewindEnabled: boolean;
  muted: boolean;
  volume: number; // 0..100
  showStatusStats: boolean;
  keyBindings: KeyBindings;
}

export const DEFAULT_SETTINGS: EmulatorSettings = {
  theme: 'classic',
  tint: 0,
  contrast: 100,
  speedMultiplier: 1,
  frameSkip: 1,
  lcdGrid: true,
  scanlines: false,
  screenFilter: 'natural',
  scaleMode: 'fit',
  showKeypad: true,
  autoMuteFF: true,
  rewindEnabled: true,
  muted: false,
  volume: 70,
  showStatusStats: true,
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

export interface RomHeaderInfo {
  title: string;
  gameCode: string;
  makerCode: string;
  version: number;
  sizeBytes: number;
  saveType: string;
  validLogo: boolean;
}

export interface RomLibraryEntry {
  id: string; // sha-256 hash or 'demo-snake'
  isDemo?: boolean;
  name: string; // display / custom short name
  originalTitle: string;
  gameCode: string;
  makerCode: string;
  fileName: string;
  sizeBytes: number;
  saveType: string;
  favorite: boolean;
  addedAt: number;
  lastPlayedAt: number;
  playTimeSec: number;
}

export interface SaveStateMetaItem {
  id: string;
  romId: string;
  slot: number;
  label: string;
  timestamp: number;
  thumbnailDataUrl: string;
  isDemo?: boolean;
}

export type ActiveCoreKind = 'demo' | 'gba';

export interface EngineTelemetry {
  fps: number;
  speed: number;
  fastForwarding: boolean;
  rewinding: boolean;
  paused: boolean;
  muted: boolean;
  frameCount: number;
  rewindFrames: number;
  rewindCapacity: number;
  romTitle: string;
  romCode: string;
  coreKind: ActiveCoreKind;
  saveType: string;
  gamepadName: string | null;
}
