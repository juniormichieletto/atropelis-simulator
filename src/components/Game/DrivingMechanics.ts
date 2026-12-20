import type { TileType } from './TileMap';

export type SurfaceType = TileType;

export interface SurfaceProfile {
  type: SurfaceType;
  label: string;
  badge: string | null;
  maxSpeedFactor: number;
  accelFactor: number;
  gripFactor: number;
  dragRate: number;
  vibrationAmp: number;
  nitroIgnoresPenalty: boolean;
  dustColor: string | null;
}

// Nitro constants
export const NITRO_MAX = 100;
export const NITRO_INITIAL = 50;
export const NITRO_MIN_TO_ACTIVATE = 15;
export const NITRO_DRAIN_PER_SEC = 34;
export const NITRO_PASSIVE_REGEN_PER_SEC = 4;
export const NITRO_SPEED_MULTIPLIER = 1.48;
export const NITRO_ACCEL_MULTIPLIER = 2.4;
export const TURBO_START_NITRO_BONUS = 25;
export const CAR_HIT_NITRO_PENALTY = 15;

// Drift constants
export const DRIFT_ENTRY_MIN_SPEED = 140;
export const DRIFT_MAINTAIN_MIN_SPEED = 110;
export const DRIFT_SPEED_FACTOR = 0.9;
export const DRIFT_TIER1_SEC = 0.45;
export const DRIFT_TIER2_SEC = 1.0;
export const DRIFT_BOOST_TIER1_SEC = 0.55;
export const DRIFT_BOOST_TIER2_SEC = 0.95;
export const DRIFT_BOOST_TIER1_MULT = 1.25;
export const DRIFT_BOOST_TIER2_MULT = 1.38;
export const DRIFT_NITRO_PER_SEC = 22;
export const DRIFT_RELEASE_NITRO_TIER1 = 8;
export const DRIFT_RELEASE_NITRO_TIER2 = 16;

// Near-Miss constants
export const NEAR_MISS_POINTS = 2;
export const NEAR_MISS_NITRO_REWARD = 18;
export const NEAR_MISS_MARGIN_PX = 42;
export const NEAR_MISS_MIN_SPEED = 160;

const ROAD_PROFILE: SurfaceProfile = {
  type: 'ROAD',
  label: 'ASFALTO',
  badge: null,
  maxSpeedFactor: 1.0,
  accelFactor: 1.0,
  gripFactor: 1.0,
  dragRate: 1.0,
  vibrationAmp: 1.0,
  nitroIgnoresPenalty: true,
  dustColor: null,
};

const SURFACE_PROFILES: Record<SurfaceType, SurfaceProfile> = {
  ROAD: ROAD_PROFILE,
  BUILDING: ROAD_PROFILE,
  SIDEWALK: {
    type: 'SIDEWALK',
    label: 'CALÇADA',
    badge: '🧱 CALÇADA',
    maxSpeedFactor: 0.95,
    accelFactor: 0.96,
    gripFactor: 0.94,
    dragRate: 0.8,
    vibrationAmp: 1.45,
    nitroIgnoresPenalty: true,
    dustColor: 'rgba(180, 185, 210, 0.35)',
  },
  GRASS: {
    type: 'GRASS',
    label: 'GRAMA',
    badge: '🌿 GRAMA',
    maxSpeedFactor: 0.78,
    accelFactor: 0.82,
    gripFactor: 0.82,
    dragRate: 0.45,
    vibrationAmp: 2.0,
    nitroIgnoresPenalty: true,
    dustColor: 'rgba(46, 204, 113, 0.55)',
  },
  SAND: {
    type: 'SAND',
    label: 'AREIA',
    badge: '🏜️ AREIA',
    maxSpeedFactor: 0.68,
    accelFactor: 0.74,
    gripFactor: 0.74,
    dragRate: 0.35,
    vibrationAmp: 2.35,
    nitroIgnoresPenalty: true,
    dustColor: 'rgba(235, 168, 92, 0.6)',
  },
  WATER: {
    type: 'WATER',
    label: 'ÁGUA',
    badge: '🌊 ÁGUA',
    maxSpeedFactor: 0.45,
    accelFactor: 0.6,
    gripFactor: 0.65,
    dragRate: 0.25,
    vibrationAmp: 1.6,
    nitroIgnoresPenalty: false,
    dustColor: 'rgba(56, 189, 248, 0.7)',
  },
};

export function getSurfaceProfile(tile: TileType): SurfaceProfile {
  return SURFACE_PROFILES[tile] ?? ROAD_PROFILE;
}

export function getDriftTier(chargeSec: number): 0 | 1 | 2 {
  if (chargeSec >= DRIFT_TIER2_SEC) return 2;
  if (chargeSec >= DRIFT_TIER1_SEC) return 1;
  return 0;
}

export function getHitNitroReward(type: 'PERSON' | 'BIKE' | 'MOTORCYCLE' | 'CAR'): number {
  switch (type) {
    case 'PERSON':
      return 8;
    case 'BIKE':
      return 12;
    case 'MOTORCYCLE':
      return 20;
    case 'CAR':
      return -CAR_HIT_NITRO_PENALTY;
  }
}

export interface NearMissParams {
  entityScreenX: number;
  entityScreenY: number;
  entityVisualHalfW: number;
  carScreenX: number;
  carHalfW: number;
  carFrontY: number;
  carRearY: number;
  carScale: number;
  playerSpeed: number;
}

export function isNearMiss(params: NearMissParams): boolean {
  if (params.playerSpeed < NEAR_MISS_MIN_SPEED) return false;
  if (params.entityScreenY < params.carFrontY || params.entityScreenY > params.carRearY + 28 * params.carScale) {
    return false;
  }
  const gapPx = Math.abs(params.entityScreenX - params.carScreenX) - (params.carHalfW + params.entityVisualHalfW);
  return gapPx > 0 && gapPx <= NEAR_MISS_MARGIN_PX * params.carScale;
}
