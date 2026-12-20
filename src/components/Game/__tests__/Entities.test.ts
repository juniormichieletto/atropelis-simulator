import { describe, it, expect, vi } from 'vitest';
import { Entity, EntityManager, ENTITY_SCALE } from '../Entities';
import { PlayerCar } from '../PlayerCar';
import { TileMap } from '../TileMap';

describe('Entity & EntityManager', () => {
  it('initializes entities with correct point values and speeds', () => {
    const person = new Entity(100, 100, 'PERSON');
    const bike = new Entity(100, 100, 'BIKE');
    const moto = new Entity(100, 100, 'MOTORCYCLE');
    const car = new Entity(100, 100, 'CAR');

    expect(person.points).toBe(1);
    expect(bike.points).toBe(2);
    expect(moto.points).toBe(5);
    expect(car.points).toBe(-5);
    expect(Math.abs(Math.sin(bike.angle * 2))).toBeLessThan(1e-6);
    expect(Math.abs(Math.sin(moto.angle * 2))).toBeLessThan(1e-6);
    expect(Math.abs(Math.sin(car.angle * 2))).toBeLessThan(1e-6);
  });

  it('updates entity position, despawns out of bounds, and turns on building collision', () => {
    const map = new TileMap();
    const person = new Entity(550, 850, 'PERSON');
    person.angle = 0;
    person.update(0.2, map);
    expect(person.x).toBeGreaterThan(550);
    expect(person.isAlive).toBe(true);

    // Move into building at row 3, col 5 (x: 500..600, y: 300..400)
    const colliderEntity = new Entity(480, 350, 'CAR');
    colliderEntity.speed = 300;
    colliderEntity.angle = 0;
    const prevAngle = colliderEntity.angle;
    colliderEntity.update(0.1, map);
    expect(colliderEntity.angle).not.toBe(prevAngle);

    // Out of bounds despawn
    const outEntity = new Entity(-50, 100, 'BIKE');
    outEntity.update(0.1, map);
    expect(outEntity.isAlive).toBe(false);
  });

  it('launches hit entities into a 3D accident arc, bounces on ground, and removes them after flight', () => {
    const person = new Entity(500, 850, 'PERSON');
    person.triggerHit(480, 850, 0, 320);

    expect(person.isHit).toBe(true);
    expect(person.vz).toBeGreaterThan(0);

    // Step mid-air flight
    person.update(0.15);
    expect(person.z).toBeGreaterThan(0);
    expect(person.spinAngle).not.toBe(0);
    expect(person.isAlive).toBe(true);

    // Render while airborne
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    person.draw3D(ctx, 640, 420, 8, 0.2);

    // Advance past maxHitDuration -> bounces and then despawns
    person.update(0.45);
    person.update(0.5);
    expect(person.isAlive).toBe(false);
  });

  it('renders 3D rear, oncoming, 3/4 diagonal, and side profile sprites for all entity types', () => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const fillRectSpy = vi.spyOn(ctx, 'fillRect');
    const scaleSpy = vi.spyOn(ctx, 'scale');
    const arcSpy = vi.spyOn(ctx, 'arc');

    const angles = [
      0.1, // rear view
      Math.PI, // oncoming front view
      Math.PI / 4, // 3/4 rear diagonal right
      (3 * Math.PI) / 4, // 3/4 front diagonal right
      Math.PI / 2, // pure side profile right
      -Math.PI / 2, // pure side profile left
    ];

    const types = ['PERSON', 'BIKE', 'MOTORCYCLE', 'CAR'] as const;
    for (const type of types) {
      const e = new Entity(100, 100, type);
      for (const relAngle of angles) {
        e.draw3D(ctx, 640, 400, 2.5, relAngle);
      }
    }

    expect(fillRectSpy).toHaveBeenCalled();
    expect(scaleSpy).toHaveBeenCalled();
    expect(arcSpy).toHaveBeenCalled();
  });

  it('spawns, updates, and projects visible entities in EntityManager', () => {
    const map = new TileMap();
    const manager = new EntityManager();
    manager.update(0.1, 450, 850, map, 0);

    expect(manager.entities.length).toBeGreaterThan(0);

    // Place an entity directly in front of the camera at (550, 850)
    manager.entities.push(new Entity(550, 850, 'MOTORCYCLE'));
    const drawables = manager.getVisibleEntityDrawables(450, 850, 0, 52, 270, 832, 1280);
    expect(drawables.length).toBeGreaterThan(0);

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    drawables[0].draw(ctx);
  });

  it('maintains realistic physical scale proportions between rival vehicles, pedestrians, and player car across all desktop and mobile resolutions', () => {
    expect(ENTITY_SCALE).toBe(2.1);

    const player = new PlayerCar(450, 850);
    const rivalCar = new Entity(450, 850, 'CAR');
    const person = new Entity(450, 850, 'PERSON');
    const moto = new Entity(450, 850, 'MOTORCYCLE');
    const bike = new Entity(450, 850, 'BIKE');

    const desktopViewports = [
      { w: 1280, h: 720 },
      { w: 1366, h: 768 },
      { w: 1920, h: 950 },
      { w: 1920, h: 1080 },
      { w: 2560, h: 1440 },
    ];

    for (const { w, h } of desktopViewports) {
      const playerDims = player.getVisualDimensions(w, h);
      const focalLength = Math.max(320, (((h - 92) - Math.floor(h * 0.38)) * 82) / 52);
      const projScaleAtPlayer = focalLength / 82;

      const rivalRearDims = rivalCar.getVisualDimensions(projScaleAtPlayer, 0);
      const rivalSideDims = rivalCar.getVisualDimensions(projScaleAtPlayer, Math.PI / 2);
      const personDims = person.getVisualDimensions(projScaleAtPlayer, 0);
      const motoDims = moto.getVisualDimensions(projScaleAtPlayer, Math.PI / 2);
      const bikeDims = bike.getVisualDimensions(projScaleAtPlayer, Math.PI / 2);

      // Rival car at same distance (tz = 82) must NEVER be wider or taller than player car (0.85..1.00)
      const widthRatio = rivalRearDims.width / playerDims.width;
      const heightRatio = rivalRearDims.height / playerDims.height;
      expect(widthRatio).toBeGreaterThanOrEqual(0.85);
      expect(widthRatio).toBeLessThanOrEqual(1.0);
      expect(heightRatio).toBeGreaterThanOrEqual(0.85);
      expect(heightRatio).toBeLessThanOrEqual(1.0);

      // Even in full side profile at tz = 82, rival car width must not exceed player car width
      expect(rivalSideDims.width / playerDims.width).toBeLessThanOrEqual(1.0);

      // Rival car ahead of player (tz = 110) must be strictly smaller than player car
      const aheadScale = focalLength / 110;
      const rivalAheadDims = rivalCar.getVisualDimensions(aheadScale, 0);
      expect(rivalAheadDims.width).toBeLessThan(playerDims.width * 0.78);
      expect(rivalAheadDims.height).toBeLessThan(playerDims.height * 0.78);

      // Standing person height must be taller than sports car roof
      expect(personDims.height).toBeGreaterThan(playerDims.height * 1.04);
      expect(personDims.height).toBeGreaterThan(rivalRearDims.height * 1.1);

      // 2-wheel vehicles must remain proportional
      expect(motoDims.width).toBeGreaterThan(playerDims.width * 0.6);
      expect(bikeDims.width).toBeGreaterThan(playerDims.width * 0.5);
    }

    // Mobile Landscape Viewport (844x390)
    const mobilePlayerDims = player.getVisualDimensions(844, 390);
    const mobileContactY = 390 - 64;
    const mobileHorizonY = Math.floor(390 * 0.35);
    const mobileFocalLength = Math.max(420, ((mobileContactY - mobileHorizonY) * 82) / 52);
    const mobileProjScale = mobileFocalLength / 82;

    const mobileRivalDims = rivalCar.getVisualDimensions(mobileProjScale, 0);
    const mobilePersonDims = person.getVisualDimensions(mobileProjScale, 0);

    expect(mobileRivalDims.width / mobilePlayerDims.width).toBeGreaterThanOrEqual(0.85);
    expect(mobileRivalDims.width / mobilePlayerDims.width).toBeLessThanOrEqual(1.0);
    expect(mobileRivalDims.height / mobilePlayerDims.height).toBeGreaterThanOrEqual(0.85);
    expect(mobileRivalDims.height / mobilePlayerDims.height).toBeLessThanOrEqual(1.02);
    expect(mobilePersonDims.height).toBeGreaterThan(mobilePlayerDims.height * 1.05);
  });

  it('multiplayer mode disables respawn: obstacle count strictly decreases after collisions', () => {
    const manager = new EntityManager();
    const map = new TileMap();

    // Initialize multiplayer with 10 finite obstacles
    manager.initMultiplayer(10, map);
    expect(manager.allowRespawn).toBe(false);
    expect(manager.entities.length).toBe(10);

    const initialCount = manager.entities.length;

    // Normal movement update: count stays at 10 (no distance despawn, no new spawns)
    manager.update(0.1, 450, 850, map, 0);
    expect(manager.entities.length).toBe(initialCount);

    // Hit the first entity
    const victim1 = manager.entities[0];
    victim1.triggerHit(450, 850, 0, 150);
    expect(victim1.isHit).toBe(true);

    // While in flight, the entity is still alive and visible
    manager.update(0.2, 450, 850, map, 0);
    expect(victim1.isAlive).toBe(true);
    expect(manager.entities.length).toBe(initialCount);

    // Advance time past maxHitDuration (0.95s) so the accident completes
    manager.update(1.0, 450, 850, map, 0);
    expect(victim1.isAlive).toBe(false);

    // Update again: victim1 is removed and NO replacement is spawned!
    manager.update(0.1, 450, 850, map, 0);
    expect(manager.entities.length).toBe(initialCount - 1);

    // Hit another entity
    const victim2 = manager.entities[0];
    victim2.triggerHit(450, 850, 0, 150);
    // Advance past maxHitDuration
    manager.update(1.0, 450, 850, map, 0);
    manager.update(0.1, 450, 850, map, 0);

    // Count must have decreased again: exactly 8 remaining
    expect(manager.entities.length).toBe(initialCount - 2);

    // In solo mode with allowRespawn = true, respawn must replenish entities
    manager.allowRespawn = true;
    manager.maxEntities = 15;
    manager.update(0.1, 450, 850, map, 0);
    expect(manager.entities.length).toBe(15);
  });

  it('synchronizes rival car palette via setCarColor for known and custom colors', () => {
    const car = new Entity(100, 100, 'CAR');
    car.setCarColor('#ff6b35');
    expect(car.color).toBe('#ff6b35');
    expect(car.palette.body).toBe('#ff6b35');
    expect(car.palette.accent).toBe('#00e5ff');

    car.setCarColor('#123456');
    expect(car.color).toBe('#123456');
    expect(car.palette.body).toBe('#123456');
  });

  it('interpolates network-mirrored NPCs smoothly and preserves active ragdoll hit physics', () => {
    const npc = new Entity(100, 100, 'CAR');
    npc.angle = 0;
    npc.setNetworkTarget(200, 140, 0, Math.PI / 2, 120, false);

    // One small frame must move smoothly toward target without snapping
    npc.update(0.05);
    expect(npc.x).toBeGreaterThan(100);
    expect(npc.x).toBeLessThan(200);
    expect(npc.y).toBeGreaterThan(100);
    expect(npc.y).toBeLessThan(140);
    expect(npc.angle).toBeGreaterThan(0);
    expect(npc.angle).toBeLessThan(Math.PI / 2);

    // Local ragdoll hit must not be overwritten back to false by stale network state
    npc.triggerHit(100, 100, 0, 250);
    expect(npc.isHit).toBe(true);
    npc.setNetworkTarget(210, 140, 0, Math.PI / 2, 120, false);
    expect(npc.isHit).toBe(true);
  });

  it('spawns multiplayer rush waves with unique IDs while avoiding player proximity', () => {
    const manager = new EntityManager();
    const map = new TileMap();
    manager.initMultiplayer(6, map);
    const initialIds = new Set(manager.entities.map((e) => e.id));
    expect(initialIds.size).toBe(6);

    const avoid = [{ x: 1000, y: 1000 }];
    const spawnedCount = manager.spawnRushWave(8, map, avoid, 280);
    expect(spawnedCount).toBe(8);
    expect(manager.entities.length).toBe(14);

    const allIds = new Set(manager.entities.map((e) => e.id));
    expect(allIds.size).toBe(14);

    for (const e of manager.entities) {
      if (!initialIds.has(e.id)) {
        expect(Math.hypot(e.x - avoid[0].x, e.y - avoid[0].y)).toBeGreaterThanOrEqual(280);
      }
    }
  });
});

describe('Part 6: Golden VIP and reactive AI', () => {
  const openMap = {
    rows: 30,
    cols: 30,
    tileSize: 100,
    isColliding: () => false,
    isWater: () => false,
  };

  it.each(['PERSON', 'BIKE', 'MOTORCYCLE', 'CAR'] as const)(
    'promotes a %s to a Golden VIP',
    (type) => {
      const entity = new Entity(500, 500, type);
      const originalPalette = entity.palette;
      const originalSpeed = entity.speed;
      expect(entity.isGoldenVip).toBe(false);

      entity.makeGoldenVip();

      expect(entity.isGoldenVip).toBe(true);
      expect(entity.points).toBe(15);
      expect(entity.color).toBe('#ffbe0b');
      expect(entity.speed).toBe(Math.max(originalSpeed, 125));
      if (type === 'CAR') {
        expect(entity.palette).toEqual({
          body: '#ffbe0b',
          bodyDark: '#d97706',
          cabin: '#fef08a',
          accent: '#ffffff',
        });
      } else {
        expect(entity.palette).toBe(originalPalette);
      }
    }
  );

  it('renders a pulsing golden halo and star only while a VIP is unhit', () => {
    const entity = new Entity(500, 500, 'MOTORCYCLE');
    const ctx = document.createElement('canvas').getContext('2d')!;
    const ellipse = vi.spyOn(ctx, 'ellipse');
    const fillText = vi.spyOn(ctx, 'fillText').mockImplementation(() => {
      expect(ctx.fillStyle).toBe('#ffbe0b');
      expect(ctx.textAlign).toBe('center');
    });
    const stroke = vi.spyOn(ctx, 'stroke');
    const scale = 2 * ENTITY_SCALE;

    entity.draw3D(ctx, 300, 400, 2, 0);
    expect(fillText).not.toHaveBeenCalled();

    entity.makeGoldenVip();
    for (const phase of [0, Math.PI / 2.8]) {
      ellipse.mockClear();
      fillText.mockClear();
      stroke.mockClear();
      entity.walkPhase = phase;
      entity.draw3D(ctx, 300, 400, 2, 0);
      const pulse = 1 + Math.sin(phase * 1.4) * 0.16;
      expect(ellipse).toHaveBeenCalledWith(
        300, 400, 4.4 * scale * pulse, 1.4 * scale * pulse, 0, 0, Math.PI * 2
      );
      expect(stroke).toHaveBeenCalled();
      expect(ellipse.mock.invocationCallOrder[0]).toBeLessThan(stroke.mock.invocationCallOrder[0]);
      expect(fillText).toHaveBeenCalledWith(
        '★', 300, 400 - 9.2 * scale - Math.sin(phase * 1.2) * 0.5 * scale
      );
    }

    fillText.mockClear();
    entity.triggerHit(400, 500, 0, 200);
    entity.draw3D(ctx, 300, 400, 2, 0);
    expect(fillText).not.toHaveBeenCalled();
  });

  it.each([
    { angle: 0, playerY: 400, turn: 0.24 },
    { angle: 0, playerY: 600, turn: -0.24 },
    { angle: Math.PI * 2, playerY: 400, turn: 0.24 },
    { angle: -Math.PI * 2, playerY: 600, turn: -0.24 },
  ])('steers a pedestrian away from a fast nearby player ($angle, $playerY)', ({ angle, playerY, turn }) => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const entity = new Entity(500, 500, 'PERSON');
      entity.angle = angle;
      const baseSpeed = entity.speed;
      entity.update(0.1, openMap, { x: 500, y: playerY, speed: 200 });

      expect(entity.angle).toBeCloseTo(angle + turn);
      expect(Math.hypot(entity.x - 500, entity.y - 500)).toBeCloseTo(baseSpeed * 1.35 * 0.1);
      expect(Math.abs(entity.y - playerY)).toBeGreaterThan(100);
    } finally {
      random.mockRestore();
    }
  });

  it.each([
    { type: 'BIKE', vip: false, multiplier: 1.18 },
    { type: 'MOTORCYCLE', vip: false, multiplier: 1.18 },
    { type: 'BIKE', vip: true, multiplier: 1.28 },
    { type: 'MOTORCYCLE', vip: true, multiplier: 1.28 },
    { type: 'PERSON', vip: true, multiplier: 1.28 },
    { type: 'CAR', vip: false, multiplier: 1 },
  ] as const)('moves $type (VIP=$vip) at $multiplier times base speed', ({ type, vip, multiplier }) => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const entity = new Entity(500, 500, type);
      if (vip) entity.makeGoldenVip();
      entity.angle = 0;
      const baseSpeed = entity.speed;
      entity.update(0.1, openMap, { x: 400, y: 500, speed: -200 });

      expect(entity.x).toBeCloseTo(500 + baseSpeed * multiplier * 0.1);
      expect(entity.y).toBeCloseTo(500);
      expect(entity.angle).toBe(0);
      expect(entity.speed).toBe(baseSpeed);
    } finally {
      random.mockRestore();
    }
  });

  it.each([
    { x: 500, y: 400, speed: 120 },
    { x: 500, y: 400, speed: 0 },
    { x: 500, y: 400, speed: -120 },
    { x: 500, y: 290, speed: 200 },
    { x: 500, y: 200, speed: 200 },
    { x: 500, y: 499, speed: 200 },
    { x: 500, y: 500, speed: 200 },
  ])('does not react outside the speed and distance thresholds (%j)', (player) => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      for (const type of ['PERSON', 'BIKE', 'MOTORCYCLE', 'CAR'] as const) {
        const entity = new Entity(500, 500, type);
        entity.angle = 0;
        entity.update(0.1, openMap, player);
        expect(entity.x).toBeCloseTo(500 + entity.speed * 0.1);
        expect(entity.y).toBe(500);
        expect(entity.angle).toBe(0);
      }
    } finally {
      random.mockRestore();
    }
  });
});

describe('Part 6: EntityManager pacing and zone spawns', () => {
  const openMap = {
    rows: 30,
    cols: 30,
    tileSize: 100,
    isColliding: () => false,
    isWater: () => false,
  };

  it.each([true, false])('updates all acts with allowRespawn=%s', (allowRespawn) => {
    const manager = new EntityManager();
    manager.allowRespawn = allowRespawn;
    manager.maxEntities = 12;
    for (const [timeLeft, id, target] of [[60, 1, 55], [40, 2, 65], [15, 3, 78]]) {
      const act = manager.setMatchTimeLeft(timeLeft);
      expect(manager.currentAct).toBe(act);
      expect(act.id).toBe(id);
      expect(act.targetMaxEntities).toBe(target);
      expect(manager.maxEntities).toBe(allowRespawn ? target : 12);
    }
  });

  it('retries blocked tiles and spawns a Golden VIP motorcycle ahead of the player', () => {
    const manager = new EntityManager();
    const map = {
      ...openMap,
      isColliding: vi.fn().mockReturnValueOnce(true).mockReturnValue(false),
      isWater: vi.fn().mockReturnValueOnce(true).mockReturnValue(false),
    };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const vip = manager.spawnGoldenVip(500, 500, map, Math.PI / 2);
      expect(vip).toMatchObject({
        type: 'MOTORCYCLE', isGoldenVip: true, points: 15, color: '#ffbe0b',
        x: 500, y: 880,
      });
      expect(manager.entities).toEqual([vip]);
      expect(map.isColliding).toHaveBeenCalledTimes(3);
      expect(map.isWater).toHaveBeenCalledTimes(2);
    } finally {
      random.mockRestore();
    }
  });

  it.each([true, false])('returns null after 25 blocked VIP attempts (building=%s)', (building) => {
    const manager = new EntityManager();
    const map = {
      ...openMap,
      isColliding: vi.fn().mockReturnValue(building),
      isWater: vi.fn().mockReturnValue(!building),
    };
    expect(manager.spawnGoldenVip(500, 500, map)).toBeNull();
    expect(manager.entities).toEqual([]);
    expect(map.isColliding).toHaveBeenCalledTimes(25);
  });

  it('spawns a VIP without a map and clamps its position to default bounds', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const manager = new EntityManager();
      expect(manager.spawnGoldenVip(2950, 20)).toMatchObject({
        type: 'MOTORCYCLE', isGoldenVip: true, x: 2920, y: 80,
      });
    } finally {
      random.mockRestore();
    }
  });

  it.each([
    { tile: 'ROAD', rand: 0.1, type: 'CAR', speed: 130 },
    { tile: 'SIDEWALK', rand: 0.1, type: 'PERSON', speed: 35 },
    { tile: 'GRASS', rand: 0.7, type: 'BIKE', speed: 70 },
    { tile: 'SAND', rand: 0.95, type: 'MOTORCYCLE', speed: 115 },
  ] as const)('spawns $type based on $tile and applies act speed', ({ tile, rand, type, speed }) => {
    const manager = new EntityManager();
    manager.setMatchTimeLeft(15);
    const map = { ...openMap, getTileAt: vi.fn().mockReturnValue(tile) };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(rand);
    try {
      manager.spawnEntity(500, 500, map);
      expect(manager.entities).toHaveLength(1);
      const entity = manager.entities[0];
      expect(map.getTileAt).toHaveBeenCalledExactlyOnceWith(entity.x, entity.y);
      expect(entity.type).toBe(type);
      expect(entity.speed).toBeCloseTo(speed * 1.18);
    } finally {
      random.mockRestore();
    }
  });

  it('forwards the player speed to entity reactive AI during manager updates', () => {
    const manager = new EntityManager();
    manager.allowRespawn = false;
    const entity = new Entity(500, 500, 'MOTORCYCLE');
    entity.angle = 0;
    manager.entities.push(entity);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      manager.update(0.1, 400, 500, openMap, 0, 200);
      expect(entity.x).toBeCloseTo(500 + 115 * 1.18 * 0.1);
      expect(entity.y).toBe(500);
    } finally {
      random.mockRestore();
    }
  });

  it('does not spawn or query zone weights when every candidate is blocked', () => {
    const manager = new EntityManager();
    const map = {
      ...openMap,
      isColliding: vi.fn().mockReturnValue(true),
      getTileAt: vi.fn().mockReturnValue('ROAD'),
    };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      manager.spawnEntity(500, 500, map);
      expect(manager.entities).toEqual([]);
      expect(map.getTileAt).not.toHaveBeenCalled();
      expect(map.isColliding).toHaveBeenCalledTimes(16);
    } finally {
      random.mockRestore();
    }
  });

  it.each([openMap, undefined])('uses fallback weights without a tile lookup (%j)', (map) => {
    const manager = new EntityManager();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    try {
      manager.spawnEntity(500, 500, map);
      expect(manager.entities).toHaveLength(1);
      expect(manager.entities[0].type).toBe('CAR');
      expect(manager.entities[0].speed).toBeCloseTo(130 * 0.92);
    } finally {
      random.mockRestore();
    }
  });
});
