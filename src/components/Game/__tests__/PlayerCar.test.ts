import { describe, it, expect, vi } from 'vitest';
import { PlayerCar } from '../PlayerCar';
import {
  DRIFT_TIER1_SEC,
  DRIFT_TIER2_SEC,
  NITRO_INITIAL,
  NITRO_MAX,
  NITRO_MIN_TO_ACTIVATE,
  NITRO_SPEED_MULTIPLIER,
  getSurfaceProfile,
} from '../DrivingMechanics';

describe('PlayerCar', () => {
  it('auto-accelerates forward by default when not braking', () => {
    const car = new PlayerCar(100, 100);
    car.update(0.5, { forward: false, backward: false, left: false, right: false, autoAccelerate: true });

    expect(car.speed).toBeGreaterThan(0);
    expect(car.x).toBeGreaterThan(100);
    expect(car.isBraking).toBe(false);
  });

  it('boosts above normal maxSpeed when forward (W/Up) is held explicitly', () => {
    const car = new PlayerCar(0, 0);
    car.speed = car.maxSpeed;
    car.update(0.5, { forward: true, backward: false, left: false, right: false, autoAccelerate: true });

    expect(car.speed).toBeGreaterThan(car.maxSpeed);
    expect(car.speed).toBeLessThanOrEqual(car.maxSpeed * 1.1);
  });

  it('brakes and reverses when backward (S/Down) is held', () => {
    const car = new PlayerCar(100, 100);
    car.speed = 100;
    car.update(1.0, { forward: false, backward: true, left: false, right: false, autoAccelerate: true });

    expect(car.isBraking).toBe(true);
    expect(car.speed).toBeLessThan(0);
  });

  it('applies passive friction when autoAccelerate is disabled and no throttle input is active', () => {
    const car = new PlayerCar(100, 100);
    car.speed = 50;
    car.update(0.5, { forward: false, backward: false, left: false, right: false, autoAccelerate: false });

    expect(car.speed).toBeLessThan(50);
    expect(car.speed).toBeGreaterThan(0);
  });

  it('steers left and right via keyboard and updates steerVisual smoothly', () => {
    const car = new PlayerCar(100, 100);
    car.speed = 150;

    car.update(0.2, { forward: true, backward: false, left: false, right: true });
    expect(car.angle).toBeGreaterThan(0);
    expect(car.steerVisual).toBeGreaterThan(0);

    const prevAngle = car.angle;
    car.update(0.4, { forward: true, backward: false, left: true, right: false });
    expect(car.angle).toBeLessThan(prevAngle);
  });

  it('computes touch/mouse steering from screen X coordinate with center deadzone', () => {
    const car = new PlayerCar(100, 100);
    const screenW = 1000;

    // Center deadzone -> drives straight (pointerSteer = 0)
    car.setPointerScreenX(500, screenW);
    expect(car.pointerSteer).toBe(0);

    // Left side -> negative steer
    car.setPointerScreenX(100, screenW);
    expect(car.pointerSteer).toBeLessThan(0);

    // Right side -> positive steer
    car.setPointerScreenX(900, screenW);
    expect(car.pointerSteer).toBeGreaterThan(0);

    car.clearTarget();
    expect(car.pointerSteer).toBeNull();
  });

  it('renders rear-view Top Gear 3000 supercar including nitro flames and brake lights', () => {
    const car = new PlayerCar(100, 100);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const fillRectSpy = vi.spyOn(ctx, 'fillRect');

    // High-speed nitro flame state
    car.speed = 260;
    car.steerVisual = 0.5;
    car.isBraking = false;
    car.drawRearView(ctx, 1280, 720);
    expect(fillRectSpy).toHaveBeenCalled();

    // Braking state
    fillRectSpy.mockClear();
    car.isBraking = true;
    car.steerVisual = -0.5;
    car.drawRearView(ctx, 1280, 720);
    expect(fillRectSpy).toHaveBeenCalled();
  });

  it('activates rechargeable Nitro, enforces activation threshold, drains, regens passively, and clamps cleanly', () => {
    const car = new PlayerCar(100, 100);
    expect(car.nitro).toBe(NITRO_INITIAL);

    // Below minimum threshold cannot activate
    car.nitro = NITRO_MIN_TO_ACTIVATE - 1;
    car.speed = 200;
    const blocked = car.update(0.1, { forward: true, backward: false, left: false, right: false, nitro: true });
    expect(blocked.nitroStarted).toBe(false);
    expect(car.isNitroActive).toBe(false);
    expect(car.nitro).toBeGreaterThan(NITRO_MIN_TO_ACTIVATE - 1); // passive regen at speed > 40

    // Above threshold activates, surges past maxSpeed, and drains
    car.nitro = NITRO_MAX;
    car.speed = car.maxSpeed;
    const started = car.update(0.2, { forward: true, backward: false, left: false, right: false, nitro: true });
    expect(started.nitroStarted).toBe(true);
    expect(car.isNitroActive).toBe(true);
    expect(car.nitro).toBeLessThan(NITRO_MAX);
    expect(car.speed).toBeGreaterThan(car.maxSpeed);

    // Stay active until completely drained
    for (let i = 0; i < 40 && car.isNitroActive; i++) {
      car.update(0.1, { forward: true, backward: false, left: false, right: false, nitro: true });
    }
    expect(car.nitro).toBe(0);
    expect(car.isNitroActive).toBe(false);
    expect(car.speed).toBeLessThanOrEqual(car.maxSpeed * NITRO_SPEED_MULTIPLIER + 0.01);

    // Clamps addNitro cleanly
    expect(car.addNitro(999)).toBe(NITRO_MAX);
    expect(car.addNitro(-999)).toBe(0);
  });

  it('enters arcade drift, recharges Nitro, releases Tier 1 & Tier 2 boosts, cancels cleanly, and blocks drift on water', () => {
    const car = new PlayerCar(100, 100);
    car.speed = 260;
    car.nitro = 20;

    // Water blocks drift entry
    const water = getSurfaceProfile('WATER');
    car.update(0.1, { forward: true, backward: false, left: false, right: true, drift: true, surface: water });
    expect(car.isDrifting).toBe(false);

    // Enter drift on road and hold until Tier 1
    car.speed = 260;
    car.update(0.1, { forward: true, backward: false, left: false, right: true, drift: true });
    expect(car.isDrifting).toBe(true);
    expect(car.driftDirection).toBe(1);
    const nitroAfterEntry = car.nitro;

    // Counter-steering while drifting widens arc smoothly
    const angleBefore = car.angle;
    car.update(DRIFT_TIER1_SEC, { forward: true, backward: false, left: true, right: false, drift: true });
    expect(car.angle).toBeGreaterThan(angleBefore);
    expect(car.driftTier).toBe(1);
    expect(car.nitro).toBeGreaterThan(nitroAfterEntry);

    // Release -> Tier 1 boost
    const rel1 = car.update(0.05, { forward: true, backward: false, left: false, right: false, drift: false });
    expect(rel1.driftBoostReleased).toBe(1);
    expect(car.isDrifting).toBe(false);
    expect(car.driftBoostTimer).toBeGreaterThan(0);

    // Hold drift until Tier 2
    car.speed = 280;
    car.update(0.1, { forward: true, backward: false, left: true, right: false, drift: true });
    car.update(DRIFT_TIER2_SEC, { forward: true, backward: false, left: true, right: false, drift: true });
    expect(car.driftTier).toBe(2);
    const rel2 = car.update(0.05, { forward: true, backward: false, left: false, right: false, drift: false });
    expect(rel2.driftBoostReleased).toBe(2);
    expect(car.driftBoostTier).toBe(2);

    // Decay drift boost timer back to 0
    for (let i = 0; i < 15; i++) {
      car.update(0.1, { forward: true, backward: false, left: false, right: false });
    }
    expect(car.driftBoostTimer).toBe(0);
    expect(car.driftBoostTier).toBe(0);

    // cancelDrift clears state without granting boost
    car.speed = 260;
    car.update(0.1, { forward: true, backward: false, left: false, right: true, drift: true });
    car.cancelDrift();
    expect(car.isDrifting).toBe(false);
    expect(car.driftTier).toBe(0);
  });

  it('applies tactile surface drag, vibration, and Nitro off-road override while keeping frozen visual dimensions', () => {
    const car = new PlayerCar(100, 100);
    const roadDims = car.getVisualDimensions(1280, 720);
    expect(roadDims.width).toBeCloseTo(164 * roadDims.scale);
    expect(roadDims.height).toBeCloseTo(72 * roadDims.scale);

    const grass = getSurfaceProfile('GRASS');
    const sand = getSurfaceProfile('SAND');
    const water = getSurfaceProfile('WATER');

    // Grass caps speed below road cruising speed
    car.speed = 350;
    for (let i = 0; i < 20; i++) {
      car.update(0.1, { forward: false, backward: false, left: false, right: false, autoAccelerate: true, surface: grass });
    }
    expect(car.speed).toBeCloseTo(car.maxSpeed * grass.maxSpeedFactor, 1);

    // Nitro ignores off-road penalty on sand
    car.nitro = 100;
    car.update(0.2, { forward: true, backward: false, left: false, right: false, nitro: true, surface: sand });
    expect(car.isNitroActive).toBe(true);
    expect(car.speed).toBeGreaterThan(car.maxSpeed * sand.maxSpeedFactor);

    // Water caps speed even with Nitro active and caps reverse speed
    car.speed = 300;
    car.update(0.2, { forward: true, backward: false, left: false, right: false, nitro: true, surface: water });
    expect(car.speed).toBeLessThanOrEqual(car.maxSpeed * water.maxSpeedFactor);

    car.speed = -50;
    car.update(1.0, { forward: false, backward: true, left: false, right: false, surface: water });
    expect(car.speed).toBeGreaterThanOrEqual(-car.maxSpeed * 0.45 * 0.6 - 0.01);

    // Draw rear view during active nitro + off-road spray + tier 2 drift sparks
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const fillRectSpy = vi.spyOn(ctx, 'fillRect');
    car.speed = 300;
    car.isBraking = false;
    car.isNitroActive = true;
    car.isDrifting = true;
    car.driftTier = 2;
    car.driftDirection = 1;
    car.driftVisual = 1;
    car.drawRearView(ctx, 1280, 720);
    expect(fillRectSpy).toHaveBeenCalled();

    // Draw drift boost gold flames when Nitro inactive but driftBoostTimer > 0
    car.isNitroActive = false;
    car.driftBoostTimer = 0.5;
    car.driftTier = 1;
    fillRectSpy.mockClear();
    car.drawRearView(ctx, 1280, 720);
    expect(fillRectSpy).toHaveBeenCalled();
  });
});
