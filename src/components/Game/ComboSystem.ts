import type { EntityType } from './Entities';

export const COMBO_WINDOW_SEC = 3.0;

export type ComboMultiplier = 1 | 2 | 3 | 4 | 5;

export interface ComboTier {
  multiplier: ComboMultiplier;
  label: string;
  isOverdrive: boolean;
  color: string;
}

export interface RadarEntityStyle {
  color: string;
  radius: number;
  ringColor?: string;
  ringRadius?: number;
}

const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19];

const COMBO_TIERS: Record<ComboMultiplier, ComboTier> = {
  1: { multiplier: 1, label: 'x1', isOverdrive: false, color: '#00e5ff' },
  2: { multiplier: 2, label: 'x2', isOverdrive: false, color: '#00f5d4' },
  3: { multiplier: 3, label: 'x3', isOverdrive: false, color: '#ffbe0b' },
  4: { multiplier: 4, label: 'x4', isOverdrive: false, color: '#ff7b00' },
  5: { multiplier: 5, label: 'x5 OVERDRIVE', isOverdrive: true, color: '#ff2a85' },
};

export function getComboMultiplier(comboHits: number): ComboMultiplier {
  if (comboHits >= 11) return 5;
  if (comboHits >= 7) return 4;
  if (comboHits >= 4) return 3;
  if (comboHits >= 2) return 2;
  return 1;
}

export function getComboTier(comboHits: number): ComboTier {
  return COMBO_TIERS[getComboMultiplier(comboHits)];
}

export function calculateComboScore(
  basePoints: number,
  comboHits: number
): { totalPoints: number; multiplier: ComboMultiplier; isOverdrive: boolean } {
  if (basePoints <= 0) {
    return { totalPoints: basePoints, multiplier: 1, isOverdrive: false };
  }
  const multiplier = getComboMultiplier(comboHits);
  return {
    totalPoints: basePoints * multiplier,
    multiplier,
    isOverdrive: multiplier === 5,
  };
}

export function getComboPitchFactor(comboHits: number): number {
  const idx = Math.max(0, Math.min(PENTATONIC_SEMITONES.length - 1, Math.floor(comboHits) - 1));
  return Math.pow(2, PENTATONIC_SEMITONES[idx] / 12);
}

export function getRadarEntityStyle(type: EntityType, pulsePhase: number = 0): RadarEntityStyle {
  switch (type) {
    case 'PERSON':
      return { color: '#FF9F43', radius: 1.8 };
    case 'BIKE':
      return { color: '#00e5ff', radius: 2.2 };
    case 'MOTORCYCLE': {
      const pulse = 0.5 + 0.5 * Math.sin(pulsePhase * 6);
      return {
        color: '#c77dff',
        radius: 2.6 + pulse * 0.7,
        ringColor: 'rgba(199, 125, 255, 0.75)',
        ringRadius: 4.0 + pulse * 1.8,
      };
    }
    case 'CAR':
      return { color: '#ff2a55', radius: 2.5 };
  }
}
