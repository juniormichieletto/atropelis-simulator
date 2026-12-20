export type ImpactType = 'PERSON' | 'BIKE' | 'MOTORCYCLE' | 'CAR' | 'WALL' | 'TAKEDOWN';

export const HITSTOP_DURATIONS: Record<ImpactType, number> = {
  PERSON: 0,
  BIKE: 0.025,
  MOTORCYCLE: 0.045,
  CAR: 0.075,
  WALL: 0.04,
  TAKEDOWN: 0.07,
};

export interface ImpactShakeConfig {
  intensity: number;
  duration: number;
  dirX: number;
  dirY: number;
}

export function getHitstopDuration(type: ImpactType): number {
  return HITSTOP_DURATIONS[type];
}

export function getImpactShakeConfig(
  type: ImpactType,
  speedRatio: number = 1,
  dirX: number = 0,
  dirY: number = 1
): ImpactShakeConfig {
  const clampedSpeed = Math.max(0.4, Math.min(1.6, speedRatio));
  const len = Math.hypot(dirX, dirY);
  const nx = len > 0.001 ? dirX / len : 0;
  const ny = len > 0.001 ? dirY / len : 1;

  switch (type) {
    case 'PERSON':
      return { intensity: 2.5 * clampedSpeed, duration: 0.1, dirX: nx, dirY: ny };
    case 'BIKE':
      return { intensity: 4.5 * clampedSpeed, duration: 0.14, dirX: nx, dirY: ny };
    case 'MOTORCYCLE':
      return { intensity: 7.5 * clampedSpeed, duration: 0.2, dirX: nx, dirY: ny };
    case 'CAR':
      return { intensity: 12 * clampedSpeed, duration: 0.28, dirX: nx, dirY: ny };
    case 'WALL':
      return { intensity: 9.5 * clampedSpeed, duration: 0.22, dirX: nx, dirY: ny };
    case 'TAKEDOWN':
      return { intensity: 14 * clampedSpeed, duration: 0.3, dirX: nx, dirY: ny };
  }
}

export class ScreenShakeState {
  intensity: number = 0;
  duration: number = 0;
  timer: number = 0;
  dirX: number = 0;
  dirY: number = 1;
  private phase: number = 0;

  trigger(config: ImpactShakeConfig): void {
    const remaining = this.duration > 0 ? this.intensity * (this.timer / this.duration) : 0;
    if (config.intensity >= remaining) {
      this.intensity = config.intensity;
      this.duration = Math.max(0.05, config.duration);
      this.timer = this.duration;
      this.dirX = config.dirX;
      this.dirY = config.dirY;
      this.phase = 0;
    }
  }

  update(dt: number): void {
    if (this.timer <= 0) return;
    this.timer = Math.max(0, this.timer - dt);
    this.phase += dt * 52;
    if (this.timer === 0) {
      this.intensity = 0;
      this.duration = 0;
    }
  }

  getOffset(): { x: number; y: number } {
    if (this.timer <= 0 || this.duration <= 0) {
      return { x: 0, y: 0 };
    }
    const decay = (this.timer / this.duration) ** 2;
    const mag = this.intensity * decay;
    const wave = Math.cos(this.phase);
    const crossWave = Math.sin(this.phase * 1.37) * 0.4;
    const px = -this.dirY;
    const py = this.dirX;
    return {
      x: (this.dirX * wave + px * crossWave) * mag,
      y: (this.dirY * wave + py * crossWave) * mag,
    };
  }

  isActive(): boolean {
    return this.timer > 0;
  }

  reset(): void {
    this.intensity = 0;
    this.duration = 0;
    this.timer = 0;
    this.dirX = 0;
    this.dirY = 1;
    this.phase = 0;
  }
}
