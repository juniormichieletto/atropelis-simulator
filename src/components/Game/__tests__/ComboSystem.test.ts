import { describe, it, expect } from 'vitest';
import {
  COMBO_WINDOW_SEC,
  calculateComboScore,
  getComboMultiplier,
  getComboPitchFactor,
  getComboTier,
  getRadarEntityStyle,
} from '../ComboSystem';

describe('ComboSystem', () => {
  it('exposes the 3.0s combo decay window and maps hit counts to multipliers and tiers', () => {
    expect(COMBO_WINDOW_SEC).toBe(3.0);

    expect(getComboMultiplier(0)).toBe(1);
    expect(getComboMultiplier(1)).toBe(1);
    expect(getComboMultiplier(2)).toBe(2);
    expect(getComboMultiplier(3)).toBe(2);
    expect(getComboMultiplier(4)).toBe(3);
    expect(getComboMultiplier(6)).toBe(3);
    expect(getComboMultiplier(7)).toBe(4);
    expect(getComboMultiplier(10)).toBe(4);
    expect(getComboMultiplier(11)).toBe(5);
    expect(getComboMultiplier(20)).toBe(5);

    expect(getComboTier(1)).toMatchObject({ multiplier: 1, label: 'x1', isOverdrive: false, color: '#00e5ff' });
    expect(getComboTier(2)).toMatchObject({ multiplier: 2, label: 'x2', isOverdrive: false, color: '#00f5d4' });
    expect(getComboTier(4)).toMatchObject({ multiplier: 3, label: 'x3', isOverdrive: false, color: '#ffbe0b' });
    expect(getComboTier(7)).toMatchObject({ multiplier: 4, label: 'x4', isOverdrive: false, color: '#ff7b00' });
    expect(getComboTier(11)).toMatchObject({ multiplier: 5, label: 'x5 OVERDRIVE', isOverdrive: true, color: '#ff2a85' });
  });

  it('multiplies positive target points without amplifying negative car penalties', () => {
    expect(calculateComboScore(1, 1)).toEqual({ totalPoints: 1, multiplier: 1, isOverdrive: false });
    expect(calculateComboScore(2, 2)).toEqual({ totalPoints: 4, multiplier: 2, isOverdrive: false });
    expect(calculateComboScore(5, 4)).toEqual({ totalPoints: 15, multiplier: 3, isOverdrive: false });
    expect(calculateComboScore(2, 7)).toEqual({ totalPoints: 8, multiplier: 4, isOverdrive: false });
    expect(calculateComboScore(5, 11)).toEqual({ totalPoints: 25, multiplier: 5, isOverdrive: true });
    expect(calculateComboScore(-5, 11)).toEqual({ totalPoints: -5, multiplier: 1, isOverdrive: false });
    expect(calculateComboScore(0, 5)).toEqual({ totalPoints: 0, multiplier: 1, isOverdrive: false });
  });

  it('increases pentatonic pitch factor monotonically and caps at the top step', () => {
    expect(getComboPitchFactor(0)).toBeCloseTo(1.0);
    expect(getComboPitchFactor(1)).toBeCloseTo(1.0);

    let prev = getComboPitchFactor(1);
    for (let hit = 2; hit <= 9; hit++) {
      const curr = getComboPitchFactor(hit);
      expect(curr).toBeGreaterThan(prev);
      prev = curr;
    }

    expect(getComboPitchFactor(15)).toBeCloseTo(getComboPitchFactor(9));
  });

  it('returns distinct radar styles for every entity type including pulsing motorcycle ring', () => {
    expect(getRadarEntityStyle('PERSON')).toEqual({ color: '#FF9F43', radius: 1.8 });
    expect(getRadarEntityStyle('BIKE')).toEqual({ color: '#00e5ff', radius: 2.2 });
    expect(getRadarEntityStyle('CAR')).toEqual({ color: '#ff2a55', radius: 2.5 });

    const motoA = getRadarEntityStyle('MOTORCYCLE', 0);
    const motoB = getRadarEntityStyle('MOTORCYCLE', Math.PI / 12);
    expect(motoA.color).toBe('#c77dff');
    expect(motoA.ringColor).toBeDefined();
    expect(motoB.ringRadius!).toBeGreaterThan(motoA.ringRadius!);
    expect(motoB.radius).toBeGreaterThan(motoA.radius);
  });
});
