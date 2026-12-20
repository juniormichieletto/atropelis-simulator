export const TAKEDOWN_BASE_POINTS = 20;
export const TAKEDOWN_BOUNTY_POINTS = 30;
export const TAKEDOWN_PAIR_COOLDOWN_SEC = 3.0;
export const TAKEDOWN_VICTIM_INVULN_SEC = 2.0;

export interface KinematicCar {
  x: number;
  y: number;
  angle: number;
  speed: number;
}

export interface TakedownResult {
  isAggressor: boolean;
  points: number;
  isBounty: boolean;
}

export function getLeaderPlayerId(
  racers: Array<{ id: string; score: number; isDisconnected?: boolean }>
): string | null {
  let leaderId: string | null = null;
  let bestScore = 0;
  let tied = false;

  for (const r of racers) {
    if (r.isDisconnected) continue;
    if (r.score > bestScore) {
      bestScore = r.score;
      leaderId = r.id;
      tied = false;
    } else if (r.score === bestScore && bestScore > 0) {
      tied = true;
    }
  }

  if (bestScore <= 0 || tied) return null;
  return leaderId;
}

export function evaluateTakedown(
  attacker: KinematicCar,
  target: KinematicCar,
  targetIsLeader: boolean
): TakedownResult {
  const attackerSpeed = Math.abs(attacker.speed);
  const targetSpeed = Math.abs(target.speed);

  if (attackerSpeed < 80) {
    return { isAggressor: false, points: 0, isBounty: false };
  }

  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const dist = Math.hypot(dx, dy);

  const forwardDot =
    dist <= 0.001
      ? 1
      : (dx * Math.cos(attacker.angle) + dy * Math.sin(attacker.angle)) / dist;

  if (forwardDot < 0.35) {
    return { isAggressor: false, points: 0, isBounty: false };
  }

  const targetForwardDot =
    dist <= 0.001
      ? -(Math.cos(attacker.angle) * Math.cos(target.angle) + Math.sin(attacker.angle) * Math.sin(target.angle))
      : (-dx * Math.cos(target.angle) - dy * Math.sin(target.angle)) / dist;

  const isAggressor =
    targetForwardDot < 0.35
      ? attackerSpeed >= targetSpeed * 0.75
      : attackerSpeed > targetSpeed + 25;

  if (!isAggressor) {
    return { isAggressor: false, points: 0, isBounty: false };
  }

  return {
    isAggressor: true,
    points: targetIsLeader ? TAKEDOWN_BOUNTY_POINTS : TAKEDOWN_BASE_POINTS,
    isBounty: targetIsLeader,
  };
}
