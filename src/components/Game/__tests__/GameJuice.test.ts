import { describe, expect, it } from 'vitest';
import { HITSTOP_DURATIONS, getHitstopDuration, getImpactShakeConfig, ScreenShakeState } from '../GameJuice';

describe('impact effects', () => {
  const impacts = [
    ['PERSON', 0, 2.5, 0.1],
    ['BIKE', 0.025, 4.5, 0.14],
    ['MOTORCYCLE', 0.045, 7.5, 0.2],
    ['CAR', 0.075, 12, 0.28],
    ['WALL', 0.04, 9.5, 0.22],
    ['TAKEDOWN', 0.07, 14, 0.3],
  ] as const;

  it.each(impacts)('returns the hitstop and shake settings for %s', (type, hitstop, intensity, duration) => {
    expect(HITSTOP_DURATIONS[type]).toBe(hitstop);
    expect(getHitstopDuration(type)).toBe(hitstop);
    expect(getImpactShakeConfig(type)).toEqual({ intensity, duration, dirX: 0, dirY: 1 });
    expect(getImpactShakeConfig(type, 1.2, -3, 4)).toEqual({
      intensity: intensity * 1.2, duration, dirX: -0.6, dirY: 0.8,
    });
  });

  it.each([-10, 0, 0.4, 1.6, 10])('clamps speed ratio %s to the supported range', speed => {
    const expected = speed <= 0.4 ? 4.8 : 19.2;
    expect(getImpactShakeConfig('CAR', speed).intensity).toBeCloseTo(expected);
  });

  it.each([[0, 0], [0.0001, -0.0001]])('falls back to a downward direction for (%s, %s)', (x, y) => {
    expect(getImpactShakeConfig('CAR', 1, x, y)).toMatchObject({ dirX: 0, dirY: 1 });
  });
});

describe('ScreenShakeState', () => {
  it('starts inactive and handles updates without a shake', () => {
    const shake = new ScreenShakeState();
    expect(shake.isActive()).toBe(false);
    shake.update(1);
    expect(shake.getOffset()).toEqual({ x: 0, y: 0 });
    expect(shake).toMatchObject({ intensity: 0, duration: 0, timer: 0, dirX: 0, dirY: 1 });
  });

  it('keeps a stronger active shake and accepts equal or stronger replacements', () => {
    const shake = new ScreenShakeState();
    shake.trigger({ intensity: 10, duration: 1, dirX: 1, dirY: 0 });
    shake.update(0.25);
    const offset = shake.getOffset();
    shake.trigger({ intensity: 7, duration: 2, dirX: 0, dirY: 1 });
    expect(shake.timer).toBe(0.75);
    expect(shake.getOffset()).toEqual(offset);
    shake.trigger({ intensity: 7.5, duration: 0.2, dirX: 0, dirY: -1 });
    expect(shake.getOffset()).toEqual({ x: 0, y: -7.5 });
    shake.trigger({ intensity: 12, duration: 0.01, dirX: -1, dirY: 0 });
    expect(shake).toMatchObject({ intensity: 12, duration: 0.05, timer: 0.05 });
    expect(shake.getOffset()).toEqual({ x: -12, y: 0 });
  });

  it('oscillates along and across the impact direction with quadratic decay until expiration', () => {
    const shake = new ScreenShakeState();
    shake.trigger({ intensity: 10, duration: 1, dirX: 0.6, dirY: 0.8 });
    expect(shake.isActive()).toBe(true);
    expect(shake.getOffset()).toEqual({ x: 6, y: 8 });
    shake.update(0.5);
    const phase = 26;
    const magnitude = 2.5;
    const cross = Math.sin(phase * 1.37) * 0.4;
    const offset = shake.getOffset();
    expect(offset.x).toBeCloseTo((0.6 * Math.cos(phase) - 0.8 * cross) * magnitude);
    expect(offset.y).toBeCloseTo((0.8 * Math.cos(phase) + 0.6 * cross) * magnitude);
    expect(Math.hypot(offset.x, offset.y)).toBeLessThan(10);
    expect(shake.timer).toBe(0.5);
    expect(shake.isActive()).toBe(true);
    shake.update(1);
    expect(shake.isActive()).toBe(false);
    expect(shake).toMatchObject({ intensity: 0, duration: 0, timer: 0 });
    expect(shake.getOffset()).toEqual({ x: 0, y: 0 });
  });

  it('resets all shake state and starts the next trigger at phase zero', () => {
    const shake = new ScreenShakeState();
    shake.trigger(getImpactShakeConfig('WALL', 1, -1, 0));
    shake.update(0.1);
    shake.reset();
    expect(shake).toMatchObject({ intensity: 0, duration: 0, timer: 0, dirX: 0, dirY: 1 });
    expect(shake.isActive()).toBe(false);
    expect(shake.getOffset()).toEqual({ x: 0, y: 0 });
    shake.trigger(getImpactShakeConfig('BIKE'));
    expect(shake.getOffset()).toEqual({ x: 0, y: 4.5 });
  });
});
