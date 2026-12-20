import { describe, expect, it } from 'vitest';
import {
  computeFavorHitPadding,
  didSweepCrossBumper,
  getMatchAct,
  pickEntityTypeForTile,
} from '../PacingSystem';
import type { TileType } from '../TileMap';

describe('getMatchAct', () => {
  it.each([60, 40.01])('returns Act 1 at %s seconds', (timeLeft) => {
    expect(getMatchAct(timeLeft)).toEqual({
      id: 1,
      label: 'ATO 1',
      bannerText: 'ATO 1: AQUECIMENTO',
      bannerColor: '#00e5ff',
      targetMaxEntities: 55,
      speedMultiplier: 0.92,
      carWeight: 0.18,
      motoWeight: 0.14,
    });
  });

  it.each([40, 25, 15.01])('returns Act 2 at %s seconds', (timeLeft) => {
    expect(getMatchAct(timeLeft)).toEqual({
      id: 2,
      label: 'ATO 2',
      bannerText: 'ATO 2: RUSH HOUR!',
      bannerColor: '#ffbe0b',
      targetMaxEntities: 65,
      speedMultiplier: 1.05,
      carWeight: 0.24,
      motoWeight: 0.18,
    });
  });

  it.each([15, 1, 0, -1])('returns Act 3 at %s seconds', (timeLeft) => {
    expect(getMatchAct(timeLeft)).toEqual({
      id: 3,
      label: 'ATO 3',
      bannerText: 'ATO 3: CAOS TOTAL!',
      bannerColor: '#ff2a85',
      targetMaxEntities: 78,
      speedMultiplier: 1.18,
      carWeight: 0.28,
      motoWeight: 0.22,
    });
  });
});

describe('pickEntityTypeForTile', () => {
  it.each([60, 40, 15])('uses road weights for the act at %s seconds', (timeLeft) => {
    const act = getMatchAct(timeLeft);
    const motorcycleThreshold = act.carWeight + act.motoWeight;
    const personThreshold = motorcycleThreshold + 0.3;
    expect(pickEntityTypeForTile('ROAD', act, -1)).toBe('CAR');
    expect(pickEntityTypeForTile('ROAD', act, act.carWeight - 0.001)).toBe('CAR');
    expect(pickEntityTypeForTile('ROAD', act, act.carWeight)).toBe('MOTORCYCLE');
    expect(pickEntityTypeForTile('ROAD', act, motorcycleThreshold - 0.001)).toBe('MOTORCYCLE');
    expect(pickEntityTypeForTile('ROAD', act, motorcycleThreshold)).toBe('BIKE');
    expect(pickEntityTypeForTile('ROAD', act, personThreshold - 0.001)).toBe('BIKE');
    expect(pickEntityTypeForTile('ROAD', act, personThreshold)).toBe('PERSON');
    expect(pickEntityTypeForTile('ROAD', act, 1.5)).toBe('PERSON');
  });

  it.each<TileType>(['SIDEWALK', 'GRASS', 'SAND'])('favors pedestrians on %s', (tile) => {
    for (const timeLeft of [60, 40, 15]) {
      const act = getMatchAct(timeLeft);
      expect(pickEntityTypeForTile(tile, act, 0)).toBe('PERSON');
      expect(pickEntityTypeForTile(tile, act, 0.649)).toBe('PERSON');
      expect(pickEntityTypeForTile(tile, act, 0.65)).toBe('BIKE');
      expect(pickEntityTypeForTile(tile, act, 0.899)).toBe('BIKE');
      expect(pickEntityTypeForTile(tile, act, 0.9)).toBe('MOTORCYCLE');
      expect(pickEntityTypeForTile(tile, act, 1)).toBe('MOTORCYCLE');
    }
  });

  it.each<TileType | undefined>([undefined, 'BUILDING', 'WATER'])(
    'uses the balanced fallback for %s',
    (tile) => {
      for (const timeLeft of [60, 40, 15]) {
        const act = getMatchAct(timeLeft);
        const motorcycleThreshold = act.carWeight + act.motoWeight;
        const personThreshold = motorcycleThreshold + 0.25;
        expect(pickEntityTypeForTile(tile, act, 0)).toBe('CAR');
        expect(pickEntityTypeForTile(tile, act, act.carWeight)).toBe('MOTORCYCLE');
        expect(pickEntityTypeForTile(tile, act, motorcycleThreshold)).toBe('BIKE');
        expect(pickEntityTypeForTile(tile, act, personThreshold - 0.001)).toBe('BIKE');
        expect(pickEntityTypeForTile(tile, act, personThreshold)).toBe('PERSON');
        expect(pickEntityTypeForTile(tile, act, 0.99)).toBe('PERSON');
      }
    }
  );
});

describe('computeFavorHitPadding', () => {
  it.each([0.65, 1, 1.5, 2])('scales hitbox adjustment by %s', (scale) => {
    expect(computeFavorHitPadding(true, scale)).toBe(8 * scale);
    expect(computeFavorHitPadding(false, scale)).toBe(-5 * scale);
  });
});

describe('didSweepCrossBumper', () => {
  it.each([100, 110, 120])('detects direct overlap at y=%s without a previous frame', (y) => {
    expect(didSweepCrossBumper(undefined, y, 100, 120)).toBe(true);
  });

  it.each([
    [undefined, 99, false],
    [undefined, 121, false],
    [90, 130, true],
    [130, 90, true],
    [90, 110, true],
    [130, 110, true],
    [80, 99, false],
    [140, 121, false],
    [90, 90, false],
    [100, 130, false],
    [120, 90, false],
  ])('checks sweep from %s to %s (expected %s)', (previous, current, expected) => {
    expect(didSweepCrossBumper(previous, current, 100, 120)).toBe(expected);
  });
});
