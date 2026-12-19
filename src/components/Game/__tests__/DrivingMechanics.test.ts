import { describe, it, expect } from 'vitest';
import {
  CAR_HIT_NITRO_PENALTY,
  DRIFT_TIER1_SEC,
  DRIFT_TIER2_SEC,
  NEAR_MISS_MARGIN_PX,
  NEAR_MISS_MIN_SPEED,
  getDriftTier,
  getHitNitroReward,
  getSurfaceProfile,
  isNearMiss,
} from '../DrivingMechanics';

describe('DrivingMechanics', () => {
  it('returns tactile surface profiles for every TileType including BUILDING fallback', () => {
    const road = getSurfaceProfile('ROAD');
    expect(road.label).toBe('ASFALTO');
    expect(road.badge).toBeNull();
    expect(road.maxSpeedFactor).toBe(1.0);
    expect(road.dustColor).toBeNull();

    const building = getSurfaceProfile('BUILDING');
    expect(building).toEqual(road);

    const sidewalk = getSurfaceProfile('SIDEWALK');
    expect(sidewalk.badge).toBe('🧱 CALÇADA');
    expect(sidewalk.maxSpeedFactor).toBe(0.95);
    expect(sidewalk.nitroIgnoresPenalty).toBe(true);

    const grass = getSurfaceProfile('GRASS');
    expect(grass.badge).toBe('🌿 GRAMA');
    expect(grass.maxSpeedFactor).toBe(0.78);
    expect(grass.vibrationAmp).toBe(2.0);
    expect(grass.nitroIgnoresPenalty).toBe(true);

    const sand = getSurfaceProfile('SAND');
    expect(sand.badge).toBe('🏜️ AREIA');
    expect(sand.maxSpeedFactor).toBe(0.68);
    expect(sand.vibrationAmp).toBe(2.35);
    expect(sand.nitroIgnoresPenalty).toBe(true);

    const water = getSurfaceProfile('WATER');
    expect(water.badge).toBe('🌊 ÁGUA');
    expect(water.maxSpeedFactor).toBe(0.45);
    expect(water.nitroIgnoresPenalty).toBe(false);
    expect(water.dustColor).toContain('rgba');
  });

  it('computes drift charge tiers accurately across thresholds', () => {
    expect(getDriftTier(0)).toBe(0);
    expect(getDriftTier(DRIFT_TIER1_SEC - 0.01)).toBe(0);
    expect(getDriftTier(DRIFT_TIER1_SEC)).toBe(1);
    expect(getDriftTier(DRIFT_TIER2_SEC - 0.01)).toBe(1);
    expect(getDriftTier(DRIFT_TIER2_SEC)).toBe(2);
    expect(getDriftTier(2.5)).toBe(2);
  });

  it('returns nitro rewards for scorable targets and penalty for CAR hits', () => {
    expect(getHitNitroReward('PERSON')).toBe(8);
    expect(getHitNitroReward('BIKE')).toBe(12);
    expect(getHitNitroReward('MOTORCYCLE')).toBe(20);
    expect(getHitNitroReward('CAR')).toBe(-CAR_HIT_NITRO_PENALTY);
  });

  it('detects near-misses strictly when passing beside a car at speed without overlapping', () => {
    const base = {
      entityScreenX: 640 + 58 + 20 + 18, // gap = 18px > 0 and <= 42
      entityScreenY: 630,
      entityVisualHalfW: 20,
      carScreenX: 640,
      carHalfW: 58,
      carFrontY: 606,
      carRearY: 648,
      carScale: 1.0,
      playerSpeed: NEAR_MISS_MIN_SPEED + 40,
    };

    expect(isNearMiss(base)).toBe(true);

    // Too slow
    expect(isNearMiss({ ...base, playerSpeed: NEAR_MISS_MIN_SPEED - 1 })).toBe(false);

    // Out of vertical range (ahead or far behind)
    expect(isNearMiss({ ...base, entityScreenY: base.carFrontY - 1 })).toBe(false);
    expect(isNearMiss({ ...base, entityScreenY: base.carRearY + 29 })).toBe(false);

    // Overlapping (collision, gap <= 0)
    expect(isNearMiss({ ...base, entityScreenX: 640 + 58 + 20 })).toBe(false);
    expect(isNearMiss({ ...base, entityScreenX: 640 + 40 })).toBe(false);

    // Too far laterally (gap > NEAR_MISS_MARGIN_PX * carScale)
    expect(isNearMiss({ ...base, entityScreenX: 640 + 58 + 20 + NEAR_MISS_MARGIN_PX + 1 })).toBe(false);

    // Exact outer margin edge scales with carScale
    expect(
      isNearMiss({
        ...base,
        carScale: 0.75,
        entityScreenX: 640 + 58 + 20 + NEAR_MISS_MARGIN_PX * 0.75,
      })
    ).toBe(true);
    expect(
      isNearMiss({
        ...base,
        carScale: 0.75,
        entityScreenX: 640 + 58 + 20 + NEAR_MISS_MARGIN_PX * 0.75 + 1,
      })
    ).toBe(false);
  });
});
