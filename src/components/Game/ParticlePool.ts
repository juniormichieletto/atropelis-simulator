export type ParticleKind = 'spark' | 'smoke' | 'debris' | 'confetti' | 'spray' | 'ring';

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  rotation: number;
  vRot: number;
}

export interface BurstOptions {
  x: number;
  y: number;
  count: number;
  color: string;
  secondaryColor?: string;
  kind: ParticleKind;
  speedMin?: number;
  speedMax?: number;
  sizeMin?: number;
  sizeMax?: number;
  lifeMin?: number;
  lifeMax?: number;
  gravity?: number;
  spreadAngle?: number;
  baseAngle?: number;
}

export const MAX_PARTICLES = 180;

export class ParticlePool {
  readonly capacity: number;
  private particles: Particle[];
  private cursor: number = 0;

  constructor(capacity: number = MAX_PARTICLES) {
    this.capacity = capacity;
    this.particles = Array.from({ length: capacity }, () => ({
      active: false,
      kind: 'spark',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 3,
      color: '#ffffff',
      life: 0,
      maxLife: 0.4,
      gravity: 0,
      rotation: 0,
      vRot: 0,
    }));
  }

  private acquire(): Particle {
    for (let i = 0; i < this.capacity; i++) {
      const idx = (this.cursor + i) % this.capacity;
      if (!this.particles[idx].active) {
        this.cursor = (idx + 1) % this.capacity;
        return this.particles[idx];
      }
    }
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    return p;
  }

  spawnBurst(options: BurstOptions): void {
    const {
      x,
      y,
      count,
      color,
      secondaryColor,
      kind,
      speedMin = 80,
      speedMax = 240,
      sizeMin = 3,
      sizeMax = 7,
      lifeMin = 0.25,
      lifeMax = 0.65,
      gravity = kind === 'smoke' || kind === 'ring' ? 0 : kind === 'debris' || kind === 'confetti' ? 320 : 120,
      spreadAngle = Math.PI * 2,
      baseAngle = -Math.PI / 2,
    } = options;

    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      const angle =
        kind === 'ring'
          ? 0
          : baseAngle + (Math.random() - 0.5) * spreadAngle;
      const speed = kind === 'ring' ? 0 : speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);

      p.active = true;
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.size = sizeMin + Math.random() * (sizeMax - sizeMin);
      p.color = secondaryColor && i % 2 === 1 ? secondaryColor : color;
      p.life = maxLife;
      p.maxLife = maxLife;
      p.gravity = gravity;
      p.rotation = Math.random() * Math.PI * 2;
      p.vRot = (Math.random() - 0.5) * 10;
    }
  }

  spawnRing(x: number, y: number, color: string, maxRadius: number = 64, life: number = 0.32): void {
    const p = this.acquire();
    p.active = true;
    p.kind = 'ring';
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.size = maxRadius;
    p.color = color;
    p.life = life;
    p.maxLife = life;
    p.gravity = 0;
    p.rotation = 0;
    p.vRot = 0;
  }

  update(dt: number): void {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }

      if (p.kind !== 'ring') {
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vRot * dt;
        if (p.kind === 'smoke') {
          p.vx *= 0.96;
          p.vy -= 40 * dt;
        }
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      const t = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = p.kind === 'ring' ? t * 0.85 : t;

      if (p.kind === 'ring') {
        const radius = p.size * (1 - t * 0.78);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 4 * t);
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'smoke' || p.kind === 'spray') {
        const radius = p.kind === 'smoke' ? p.size * (1.8 - t * 0.8) : p.size * (0.6 + t * 0.5);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'debris' || p.kind === 'confetti') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.5, -p.size * 0.3, p.size, p.kind === 'confetti' ? p.size * 0.45 : p.size * 0.65);
      } else {
        // spark
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      }

      ctx.restore();
    }
  }

  getActiveCount(): number {
    let count = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.particles[i].active) count++;
    }
    return count;
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.particles[i].active = false;
    }
    this.cursor = 0;
  }
}
