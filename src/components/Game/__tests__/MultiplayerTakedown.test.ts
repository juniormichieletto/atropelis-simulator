import { describe, it, expect } from 'vitest';
import {
  TAKEDOWN_BASE_POINTS,
  TAKEDOWN_BOUNTY_POINTS,
  evaluateTakedown,
  getLeaderPlayerId,
} from '../MultiplayerTakedown';

describe('MultiplayerTakedown', () => {
  it('identifies a sole positive leader and returns null on ties, zero scores, or disconnected-only leaders', () => {
    expect(getLeaderPlayerId([])).toBeNull();
    expect(getLeaderPlayerId([{ id: 'a', score: 0 }, { id: 'b', score: -5 }])).toBeNull();
    expect(getLeaderPlayerId([{ id: 'a', score: 25 }, { id: 'b', score: 25 }])).toBeNull();
    expect(getLeaderPlayerId([{ id: 'a', score: 50, isDisconnected: true }, { id: 'b', score: 10 }])).toBe('b');
    expect(getLeaderPlayerId([{ id: 'a', score: 50 }, { id: 'b', score: 30 }])).toBe('a');
  });

  it('awards rear-end and T-bone aggressor takedowns and grants leader bounty +30', () => {
    // Rear-end takedown (same heading, attacker faster behind target)
    const rearHit = evaluateTakedown(
      { x: 100, y: 100, angle: 0, speed: 300 },
      { x: 120, y: 100, angle: 0, speed: 200 },
      false
    );
    expect(rearHit).toEqual({ isAggressor: true, points: TAKEDOWN_BASE_POINTS, isBounty: false });

    // T-bone side hit against leader -> bounty +30
    const tBoneLeader = evaluateTakedown(
      { x: 100, y: 100, angle: 0, speed: 220 },
      { x: 120, y: 100, angle: Math.PI / 2, speed: 260 },
      true
    );
    expect(tBoneLeader).toEqual({ isAggressor: true, points: TAKEDOWN_BOUNTY_POINTS, isBounty: true });

    // Slow contact (< 80) never scores
    expect(
      evaluateTakedown(
        { x: 100, y: 100, angle: 0, speed: 60 },
        { x: 120, y: 100, angle: 0, speed: 0 },
        true
      )
    ).toEqual({ isAggressor: false, points: 0, isBounty: false });

    // Victim struck from behind (forwardDot < 0.35) does not score
    expect(
      evaluateTakedown(
        { x: 120, y: 100, angle: 0, speed: 200 },
        { x: 100, y: 100, angle: 0, speed: 320 },
        true
      )
    ).toEqual({ isAggressor: false, points: 0, isBounty: false });
  });

  it('breaks symmetry on head-on collisions so only a clearly faster attacker scores', () => {
    // Same speed head-on -> blocked (prevents +20/+20 farming exploit)
    expect(
      evaluateTakedown(
        { x: 100, y: 100, angle: 0, speed: 250 },
        { x: 120, y: 100, angle: Math.PI, speed: 250 },
        false
      )
    ).toEqual({ isAggressor: false, points: 0, isBounty: false });

    // Within +25 margin -> still blocked
    expect(
      evaluateTakedown(
        { x: 100, y: 100, angle: 0, speed: 275 },
        { x: 120, y: 100, angle: Math.PI, speed: 250 },
        false
      )
    ).toEqual({ isAggressor: false, points: 0, isBounty: false });

    // Clearly faster (> +25) -> aggressor wins
    expect(
      evaluateTakedown(
        { x: 100, y: 100, angle: 0, speed: 320 },
        { x: 120, y: 100, angle: Math.PI, speed: 250 },
        false
      )
    ).toEqual({ isAggressor: true, points: TAKEDOWN_BASE_POINTS, isBounty: false });
  });
});
