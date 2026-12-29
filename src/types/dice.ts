export type DiceSides = 4 | 6 | 8 | 10 | 12 | 20;

export type DiceFinishId = 'gading' | 'obsidian' | 'rubi' | 'kuningan' | 'safir';

export type TraySurfaceId = 'felt' | 'kulit' | 'kayu' | 'marmer';

export type CameraPresetId = 'isometric' | 'top' | 'closeup';

export interface DiceFinish {
  id: DiceFinishId;
  label: string;
  swatch: string;
  bodyColor: string;
  faceColor: string;
  pipColor: string;
  accentPipColor: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  transparent?: boolean;
  opacity?: number;
  transmission?: number;
  attenuationColor?: string;
  soundProfile: 'resin' | 'stone' | 'metal';
}

export interface TraySurface {
  id: TraySurfaceId;
  label: string;
  swatch: string;
  restitution: number;
  friction: number;
  soundProfile: 'felt' | 'leather' | 'wood' | 'marble';
}

export interface RollRecord {
  id: string;
  timestamp: number;
  sides: DiceSides;
  count: number;
  values: number[];
  total: number;
  finish: DiceFinishId;
}

export const DICE_SIDES_OPTIONS: DiceSides[] = [6, 4, 8, 10, 12, 20];

export const DICE_FINISHES: DiceFinish[] = [
  {
    id: 'gading',
    label: 'Gading',
    swatch: '#EAE2D0',
    bodyColor: '#E8DEC8',
    faceColor: '#EFE7D6',
    pipColor: '#1E1B18',
    accentPipColor: '#A82626',
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.65,
    clearcoatRoughness: 0.14,
    soundProfile: 'resin',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    swatch: '#222428',
    bodyColor: '#1A1C20',
    faceColor: '#21242A',
    pipColor: '#D6AE5E',
    accentPipColor: '#F2CC7C',
    roughness: 0.28,
    metalness: 0.12,
    clearcoat: 0.45,
    clearcoatRoughness: 0.2,
    soundProfile: 'stone',
  },
  {
    id: 'rubi',
    label: 'Rubi',
    swatch: '#9B1D2C',
    bodyColor: '#7D1422',
    faceColor: '#911A2B',
    pipColor: '#F6EFE2',
    accentPipColor: '#FFE08A',
    roughness: 0.12,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.88,
    transmission: 0.55,
    attenuationColor: '#B51F33',
    soundProfile: 'resin',
  },
  {
    id: 'kuningan',
    label: 'Kuningan',
    swatch: '#C89D4C',
    bodyColor: '#C59A4B',
    faceColor: '#CC9F4F',
    pipColor: '#1E160D',
    accentPipColor: '#4A1812',
    roughness: 0.28,
    metalness: 0.88,
    clearcoat: 0.2,
    clearcoatRoughness: 0.3,
    soundProfile: 'metal',
  },
  {
    id: 'safir',
    label: 'Safir',
    swatch: '#1F4B82',
    bodyColor: '#183C6B',
    faceColor: '#1D4980',
    pipColor: '#E9EEF5',
    accentPipColor: '#F2C15A',
    roughness: 0.18,
    metalness: 0.15,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    soundProfile: 'resin',
  },
];

export const TRAY_SURFACES: TraySurface[] = [
  {
    id: 'felt',
    label: 'Felt',
    swatch: '#1B4332',
    restitution: 0.28,
    friction: 0.58,
    soundProfile: 'felt',
  },
  {
    id: 'kulit',
    label: 'Kulit',
    swatch: '#5C3A27',
    restitution: 0.34,
    friction: 0.5,
    soundProfile: 'leather',
  },
  {
    id: 'kayu',
    label: 'Kayu',
    swatch: '#7B5233',
    restitution: 0.44,
    friction: 0.38,
    soundProfile: 'wood',
  },
  {
    id: 'marmer',
    label: 'Marmer',
    swatch: '#2C3137',
    restitution: 0.52,
    friction: 0.28,
    soundProfile: 'marble',
  },
];

export const CAMERA_PRESETS: { id: CameraPresetId; label: string }[] = [
  { id: 'isometric', label: 'Isometrik' },
  { id: 'top', label: 'Atas' },
  { id: 'closeup', label: 'Dekat' },
];

export function getFinish(id: DiceFinishId): DiceFinish {
  return DICE_FINISHES.find((f) => f.id === id) ?? DICE_FINISHES[0];
}

export function getTraySurface(id: TraySurfaceId): TraySurface {
  return TRAY_SURFACES.find((s) => s.id === id) ?? TRAY_SURFACES[0];
}
