import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PARTICLES, ParticlePool, type ParticleKind } from '../ParticlePool';

describe('ParticlePool', () => {
  let pool: ParticlePool;
  let ctx: CanvasRenderingContext2D;

  const burst = {
    x: 10, y: 20, count: 1, color: '#123456',
    speedMin: 20, speedMax: 20, sizeMin: 10, sizeMax: 10,
    lifeMin: 1, lifeMax: 1, baseAngle: 0, spreadAngle: 0,
  };

  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    pool = new ParticlePool(4);
    ctx = document.createElement('canvas').getContext('2d')!;
  });

  afterEach(() => vi.restoreAllMocks());

  it('initializes an empty pool with the default or supplied capacity', () => {
    expect(MAX_PARTICLES).toBe(180);
    expect(new ParticlePool().capacity).toBe(MAX_PARTICLES);
    expect(pool.capacity).toBe(4);
    expect(pool.getActiveCount()).toBe(0);
    pool.update(1);
    pool.draw(ctx);
    expect(ctx.save).not.toHaveBeenCalled();
    pool.spawnBurst({ ...burst, kind: 'spark', count: 0 });
    expect(pool.getActiveCount()).toBe(0);
  });

  it('uses default burst ranges and alternates the secondary color', () => {
    const colors: string[] = [];
    vi.mocked(ctx.fillRect).mockImplementation(() => colors.push(ctx.fillStyle as string));
    pool.spawnBurst({ x: 10, y: 20, count: 3, kind: 'spark', color: 'red', secondaryColor: 'blue' });
    pool.update(0.1);
    pool.draw(ctx);
    expect(colors).toEqual(['red', 'blue', 'red']);
    // Random 0.75 gives angle 0, speed 200, size 6 and lifetime 0.55.
    expect(ctx.fillRect).toHaveBeenNthCalledWith(1, 27, 18.2, 6, 6);
    expect(ctx.globalAlpha).toBeCloseTo(0.45 / 0.55);
    expect(pool.getActiveCount()).toBe(3);
  });

  it.each([
    ['spark', 120], ['smoke', 0], ['debris', 320],
    ['confetti', 320], ['spray', 120], ['ring', 0],
  ] as const)('updates and renders %s with its default gravity', (kind: ParticleKind, gravity) => {
    pool.spawnBurst({ ...burst, kind });
    pool.update(0.25);
    pool.draw(ctx);

    const x = 15;
    const y = 20 + gravity * 0.25 ** 2;
    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(1);
    expect(ctx.globalAlpha).toBeCloseTo(kind === 'ring' ? 0.75 * 0.85 : 0.75);

    if (kind === 'ring') {
      expect(ctx.strokeStyle).toBe(burst.color);
      expect(ctx.lineWidth).toBe(3);
      expect(ctx.arc).toHaveBeenCalledWith(10, 20, expect.closeTo(4.15), 0, 2 * Math.PI);
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
    } else {
      expect(ctx.fillStyle).toBe(burst.color);
      if (kind === 'smoke' || kind === 'spray') {
        expect(ctx.arc).toHaveBeenCalledWith(x, y, expect.closeTo(kind === 'smoke' ? 12 : 9.75), 0, 2 * Math.PI);
        expect(ctx.fill).toHaveBeenCalledTimes(1);
      } else if (kind === 'debris' || kind === 'confetti') {
        expect(ctx.translate).toHaveBeenCalledWith(x, y);
        expect(ctx.rotate).toHaveBeenCalledWith(expect.closeTo(1.5 * Math.PI + 0.625));
        expect(ctx.fillRect).toHaveBeenCalledWith(-5, -3, 10, kind === 'confetti' ? 4.5 : 6.5);
      } else {
        expect(ctx.fillRect).toHaveBeenCalledWith(x - 5, y - 5, 10, 10);
      }
    }

    pool.update(0.75);
    expect(pool.getActiveCount()).toBe(0);
    pool.draw(ctx);
    expect(ctx.save).toHaveBeenCalledTimes(1);
  });

  it('applies smoke drag and upward acceleration on subsequent updates', () => {
    pool.spawnBurst({ ...burst, kind: 'smoke', gravity: 16 });
    pool.update(0.25);
    pool.update(0.25);
    pool.draw(ctx);
    expect(ctx.arc).toHaveBeenCalledWith(expect.closeTo(19.8), 20.5, 14, 0, 2 * Math.PI);
  });

  it('expands and fades default and custom rings without moving their centers', () => {
    pool.spawnRing(10, 20, 'red');
    pool.spawnRing(30, 40, 'blue', 100, 1);
    pool.update(0.24);
    pool.draw(ctx);
    expect(ctx.arc).toHaveBeenNthCalledWith(1, 10, 20, expect.closeTo(64 * (1 - 0.25 * 0.78)), 0, 2 * Math.PI);
    expect(ctx.arc).toHaveBeenNthCalledWith(2, 30, 40, expect.closeTo(100 * (1 - 0.76 * 0.78)), 0, 2 * Math.PI);
    expect(ctx.lineWidth).toBeCloseTo(3.04);
    pool.update(0.6);
    pool.draw(ctx);
    expect(pool.getActiveCount()).toBe(1);
    expect(ctx.lineWidth).toBe(1.5);
    expect(ctx.strokeStyle).toBe('blue');
    expect(ctx.globalAlpha).toBeCloseTo(0.16 * 0.85);
    pool.update(0.2);
    expect(pool.getActiveCount()).toBe(0);
  });

  it('reuses expired slots and overwrites the oldest slots when capacity is exceeded', () => {
    pool = new ParticlePool(3);
    pool.spawnBurst({ ...burst, kind: 'spark', count: 2 });
    pool.spawnBurst({ ...burst, kind: 'spark', lifeMin: 0.1, lifeMax: 0.1 });
    pool.update(0.2);
    expect(pool.getActiveCount()).toBe(2);
    pool.spawnRing(40, 50, 'red');
    expect(pool.getActiveCount()).toBe(3);
    pool.spawnBurst({ ...burst, kind: 'spark', count: 4, x: 100 });
    expect(pool.getActiveCount()).toBe(3);
    pool.spawnRing(60, 70, 'blue');
    pool.draw(ctx);
    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
    expect(ctx.fillRect).toHaveBeenCalledWith(95, 15, 10, 10);
    expect(ctx.arc).toHaveBeenCalledTimes(1);
    expect(ctx.arc).toHaveBeenCalledWith(60, 70, expect.closeTo(64 * 0.22), 0, 2 * Math.PI);
  });

  it('clears all active particles and resets allocation order', () => {
    pool.spawnBurst({ ...burst, kind: 'spark', count: 3 });
    pool.clear();
    expect(pool.getActiveCount()).toBe(0);
    pool.draw(ctx);
    expect(ctx.save).not.toHaveBeenCalled();
    pool.spawnRing(10, 20, 'red');
    pool.spawnRing(30, 40, 'blue');
    pool.draw(ctx);
    expect(ctx.arc).toHaveBeenNthCalledWith(1, 10, 20, expect.any(Number), 0, 2 * Math.PI);
    expect(ctx.arc).toHaveBeenNthCalledWith(2, 30, 40, expect.any(Number), 0, 2 * Math.PI);
    expect(pool.getActiveCount()).toBe(2);
  });
});
