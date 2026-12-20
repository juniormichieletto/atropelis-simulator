import type { TileType } from './TileMap';
import type { EntityType } from './Entities';

export type MatchActId = 1 | 2 | 3;

export interface MatchActConfig {
  id: MatchActId;
  label: string;
  bannerText: string;
  bannerColor: string;
  targetMaxEntities: number;
  speedMultiplier: number;
  carWeight: number;
  motoWeight: number;
}

export const GOLDEN_VIP_POINTS = 15;
export const GOLDEN_VIP_NITRO_REWARD = 40;
export const FAVOR_SCORABLE_PADDING_PX = 8;
export const FAVOR_PENALTY_SHRINK_PX = 5;

const ACT_1: MatchActConfig = {
  id: 1,
  label: 'ATO 1',
  bannerText: 'ATO 1: AQUECIMENTO',
  bannerColor: '#00e5ff',
  targetMaxEntities: 55,
  speedMultiplier: 0.92,
  carWeight: 0.18,
  motoWeight: 0.14,
};

const ACT_2: MatchActConfig = {
  id: 2,
  label: 'ATO 2',
  bannerText: 'ATO 2: RUSH HOUR!',
  bannerColor: '#ffbe0b',
  targetMaxEntities: 65,
  speedMultiplier: 1.05,
  carWeight: 0.24,
  motoWeight: 0.18,
};

const ACT_3: MatchActConfig = {
  id: 3,
  label: 'ATO 3',
  bannerText: 'ATO 3: CAOS TOTAL!',
  bannerColor: '#ff2a85',
  targetMaxEntities: 78,
  speedMultiplier: 1.18,
  carWeight: 0.28,
  motoWeight: 0.22,
};

export function getMatchAct(timeLeft: number): MatchActConfig {
  if (timeLeft <= 15) return ACT_3;
  if (timeLeft <= 40) return ACT_2;
  return ACT_1;
}

/**
 * Zone-based entity selection weighted by the current match act.
 */
export function pickEntityTypeForTile(
  tile: TileType | undefined,
  act: MatchActConfig,
  rand: number
): EntityType {
  const r = Math.max(0, Math.min(0.999999, rand));

  if (tile === 'ROAD') {
    if (r < act.carWeight) return 'CAR';
    if (r < act.carWeight + act.motoWeight) return 'MOTORCYCLE';
    if (r < act.carWeight + act.motoWeight + 0.3) return 'BIKE';
    return 'PERSON';
  }

  if (tile === 'SIDEWALK' || tile === 'GRASS' || tile === 'SAND') {
    if (r < 0.65) return 'PERSON';
    if (r < 0.9) return 'BIKE';
    return 'MOTORCYCLE';
  }

  // Fallback balanced distribution
  if (r < act.carWeight) return 'CAR';
  if (r < act.carWeight + act.motoWeight) return 'MOTORCYCLE';
  if (r < act.carWeight + act.motoWeight + 0.25) return 'BIKE';
  return 'PERSON';
}

/**
 * Favor-the-Player collision padding:
 * - Scorable targets receive generous horizontal forgiveness (+8px * scale)
 * - Penalty targets (CAR) receive slightly tighter hitboxes (-5px * scale)
 */
export function computeFavorHitPadding(isScorable: boolean, carScale: number): number {
  return isScorable
    ? FAVOR_SCORABLE_PADDING_PX * carScale
    : -FAVOR_PENALTY_SHRINK_PX * carScale;
}

/**
 * Swept anti-tunneling check against the player's screen-space bumper band.
 * Catches both direct overlap and fast/Nitro crossings between frames.
 */
export function didSweepCrossBumper(
  prevScreenY: number | undefined,
  currScreenY: number,
  carFrontY: number,
  carRearY: number
): boolean {
  if (currScreenY >= carFrontY && currScreenY <= carRearY) {
    return true;
  }
  if (prevScreenY === undefined) {
    return false;
  }
  return (
    (prevScreenY < carFrontY && currScreenY > carRearY) ||
    (prevScreenY > carRearY && currScreenY < carFrontY)
  );
}
