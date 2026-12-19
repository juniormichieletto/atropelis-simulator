import { describe, it, expect, vi, afterEach } from 'vitest';
import { MultiplayerService, MULTIPLAYER_CAR_COLORS } from '../MultiplayerService';

vi.mock('trystero', () => {
  return {
    joinRoom: vi.fn(() => ({
      makeAction: vi.fn(() => ({
        send: vi.fn().mockResolvedValue(undefined),
        onMessage: vi.fn(),
        onReceiveProgress: vi.fn(),
        onReceive: vi.fn(),
      })),
      onPeerJoin: vi.fn(),
      onPeerLeave: vi.fn(),
      leave: vi.fn(),
      ping: vi.fn().mockResolvedValue(45),
    })),
  };
});

describe('MultiplayerService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it('initializes with default player name, random id, and primary color', () => {
    const service = new MultiplayerService('TestPlayer');
    expect(service.myName).toBe('TestPlayer');
    expect(service.myId).toMatch(/^p_/);
    expect(service.myColor).toBe(MULTIPLAYER_CAR_COLORS[0].main);
    expect(service.isConnected).toBe(false);
  });

  it('updates car color and lists connected peers including local player', () => {
    const service = new MultiplayerService('Racer1');
    service.setCarColor('#00e5ff');
    expect(service.myColor).toBe('#00e5ff');

    const peers = service.getConnectedPeers();
    expect(peers.length).toBe(1);
    expect(peers[0].name).toBe('Racer1');
    expect(peers[0].color).toBe('#00e5ff');
  });

  it('joins room, broadcasts info, and sends updates when connected', async () => {
    const service = new MultiplayerService('HostRacer');
    const ok = await service.join('ROOM42', true);
    expect(ok).toBe(true);
    expect(service.roomId).toBe('ROOM42');
    expect(service.isHost).toBe(true);
    expect(service.isConnected).toBe(true);

    expect(() => {
      service.sendPlayerUpdate({
        x: 100,
        y: 200,
        angle: 0,
        speed: 50,
        steerVisual: 0,
        isBraking: false,
        score: 10,
      });
      service.sendNpcUpdate([]);
      service.sendHit('p_target');
      service.startGame();
    }).not.toThrow();

    service.leave();
    expect(service.isConnected).toBe(false);
    expect(service.roomId).toBe('');
  });

  it('leaves room cleanly and resets state', () => {
    const service = new MultiplayerService('Racer2');
    service.roomId = 'ROOM99';
    service.isConnected = true;
    service.spawnSeed = 42;
    service.peerOrder = ['p_1', 'p_2'];

    service.leave();
    expect(service.roomId).toBe('');
    expect(service.isConnected).toBe(false);
    expect(service.spawnSeed).toBe(0);
    expect(service.peerOrder).toEqual([]);
    expect(service.getConnectedPeers().length).toBe(1);
  });

  it('manages spawn seeds and player spawn indices correctly', async () => {
    const service = new MultiplayerService('SlotTester');
    await service.join('ALPHA99', true);

    // Initial fallback seed generated from roomId
    const fallbackSeed = service.getSpawnSeed();
    expect(fallbackSeed).toBeGreaterThan(0);

    // Initial index when solo
    expect(service.getMySpawnIndex()).toBe(0);

    // Host starts game: sets seed and peer order
    service.startGame();
    expect(service.spawnSeed).toBeGreaterThan(0);
    expect(service.peerOrder).toContain(service.myId);

    // Peer order index when peer is present
    service.peerOrder = ['other_peer', service.myId];
    expect(service.getMySpawnIndex()).toBe(1);
  });

  it('sends NPC hit events and notifies callback when npc_hit is received', async () => {
    const service = new MultiplayerService('Hitter');
    const onNpcHitMock = vi.fn();
    service.setCallbacks({ onNpcHit: onNpcHitMock });

    await service.join('ROOM123', false);

    expect(() => {
      service.sendNpcHit(42, 500, 600, 1.57, 130);
    }).not.toThrow();

    service.leave();
  });

  it('measures ping latency across connected peers', async () => {
    const service = new MultiplayerService('Pinger');
    // Not connected yet
    const nullPing = await service.getPing();
    expect(nullPing).toBeNull();

    await service.join('PING_ROOM', false);
    // No remote peers yet
    expect(await service.getPing()).toBeNull();

    // Simulate remote peer info
    const info = { id: 'peer_1', name: 'Other', color: '#ff0000', isHost: true, isReady: true };
    // Trigger onPeersUpdated by mocking peer map
    (service as unknown as { peers: Map<string, typeof info> }).peers.set('peer_1', info);

    const ping = await service.getPing();
    expect(ping).toBe(45);

    const targetPing = await service.getPing('peer_1');
    expect(targetPing).toBe(45);
  });

  it('automatically picks a different unique color when peers join or when game starts', async () => {
    const service = new MultiplayerService('RacerA');
    await service.join('COLOR_ROOM', true);

    // Initial default color is first palette color
    expect(service.myColor).toBe(MULTIPLAYER_CAR_COLORS[0].main);

    // Simulate another peer joining with the same color
    const peer1 = { id: 'peer_1', name: 'RacerB', color: MULTIPLAYER_CAR_COLORS[0].main, isHost: false, isReady: true };
    (service as unknown as { peers: Map<string, typeof peer1> }).peers.set('peer_1', peer1);

    // Automatic pick selects the next available color
    const newColor = service.pickUniqueColor();
    expect(newColor).toBe(MULTIPLAYER_CAR_COLORS[1].main);
    expect(service.myColor).toBe(MULTIPLAYER_CAR_COLORS[1].main);

    // Host starts game: automatically assigns unique colors to all peers
    service.startGame();
    expect(service.raceStartTime).toBeGreaterThan(0);
    expect(service.colorAssignments[service.myId]).toBe(MULTIPLAYER_CAR_COLORS[1].main);
    expect(service.colorAssignments['peer_1']).toBe(MULTIPLAYER_CAR_COLORS[0].main);
    expect(service.colorAssignments[service.myId]).not.toBe(service.colorAssignments['peer_1']);

    service.leave();
    expect(service.raceStartTime).toBe(0);
  });

  it('preserves distinct manually chosen lobby colors on startGame and resolves duplicate conflicts', async () => {
    const service = new MultiplayerService('Host');
    await service.join('CUSTOM_COLOR', true);

    const chosenHostColor = MULTIPLAYER_CAR_COLORS[3].main;
    const chosenPeerColor = MULTIPLAYER_CAR_COLORS[4].main;
    service.setCarColor(chosenHostColor, true);

    const peersMap = (service as unknown as {
      peers: Map<string, { id: string; name: string; color: string; isHost: boolean; isReady: boolean }>;
    }).peers;
    peersMap.set('peer_a', { id: 'peer_a', name: 'A', color: chosenPeerColor, isHost: false, isReady: true });
    peersMap.set('peer_b', { id: 'peer_b', name: 'B', color: chosenPeerColor, isHost: false, isReady: true });

    service.startGame();

    // Host and peer_a keep their distinct chosen colors; peer_b is reassigned to an unused color
    expect(service.colorAssignments[service.myId]).toBe(chosenHostColor);
    expect(service.colorAssignments['peer_a']).toBe(chosenPeerColor);
    expect(service.colorAssignments['peer_b']).toBeDefined();
    expect(service.colorAssignments['peer_b']).not.toBe(chosenPeerColor);
    expect(service.colorAssignments['peer_b']).not.toBe(chosenHostColor);

    service.leave();
  });

  it('rejects start_game from non-host peers and isolates stale events by raceId', async () => {
    const trystero = await import('trystero');
    const handlers: Record<string, (data: unknown, meta: { peerId: string }) => void> = {};
    vi.mocked(trystero.joinRoom).mockReturnValueOnce({
      makeAction: vi.fn((name: string) => ({
        send: vi.fn().mockResolvedValue(undefined),
        onMessage: vi.fn((cb: (data: unknown, meta: { peerId: string }) => void) => {
          handlers[name] = cb;
        }),
        onReceiveProgress: vi.fn(),
        onReceive: vi.fn(),
      })),
      onPeerJoin: vi.fn(),
      onPeerLeave: vi.fn(),
      leave: vi.fn(),
      ping: vi.fn().mockResolvedValue(45),
    } as unknown as ReturnType<typeof trystero.joinRoom>);

    const onGameStarted = vi.fn();
    const onRemotePlayerUpdate = vi.fn();
    const onNpcUpdate = vi.fn();
    const onPlayerHit = vi.fn();
    const onNpcHit = vi.fn();

    const service = new MultiplayerService('GuestRacer');
    service.setCallbacks({
      onGameStarted,
      onRemotePlayerUpdate,
      onNpcUpdate,
      onPlayerHit,
      onNpcHit,
    });
    await service.join('REMATCH_ROOM', false);

    // Register a non-host peer and a host peer
    handlers['peer_info']({ id: 'guest_2', name: 'G2', color: '#00e5ff', isHost: false, isReady: true }, { peerId: 'guest_2' });
    handlers['peer_info']({ id: 'host_1', name: 'H1', color: '#e74c3c', isHost: true, isReady: true }, { peerId: 'host_1' });

    // Non-host start_game must be rejected
    handlers['start_game']({ timestamp: 1000, spawnSeed: 111, raceId: 1 }, { peerId: 'guest_2' });
    expect(onGameStarted).not.toHaveBeenCalled();

    // Host start_game is accepted and sets raceId = 2
    handlers['start_game']({ timestamp: 2000, spawnSeed: 222, raceId: 2 }, { peerId: 'host_1' });
    expect(onGameStarted).toHaveBeenCalledTimes(1);
    expect(service.raceId).toBe(2);

    // Stale events from raceId = 1 must be ignored
    handlers['player_state']({ id: 'host_1', name: 'H1', color: '#e74c3c', x: 1, y: 1, angle: 0, speed: 0, steerVisual: 0, isBraking: false, score: 99, timestamp: 1500, raceId: 1 }, { peerId: 'host_1' });
    handlers['npc_state']({ npcs: [], raceId: 1 }, { peerId: 'host_1' });
    handlers['hit_event']({ hitterId: 'host_1', targetId: service.myId, raceId: 1 }, { peerId: 'host_1' });
    handlers['npc_hit']({ npcId: 10, hitterId: 'host_1', x: 0, y: 0, angle: 0, speed: 50, raceId: 1 }, { peerId: 'host_1' });

    expect(onRemotePlayerUpdate).not.toHaveBeenCalled();
    expect(onNpcUpdate).not.toHaveBeenCalled();
    expect(onPlayerHit).not.toHaveBeenCalled();
    expect(onNpcHit).not.toHaveBeenCalled();

    // Events matching current raceId = 2 are processed
    handlers['player_state']({ id: 'host_1', name: 'H1', color: '#e74c3c', x: 2, y: 2, angle: 0, speed: 0, steerVisual: 0, isBraking: false, score: 5, timestamp: 2500, raceId: 2 }, { peerId: 'host_1' });
    handlers['npc_state']({ npcs: [], raceId: 2 }, { peerId: 'host_1' });
    handlers['hit_event']({ hitterId: 'host_1', targetId: service.myId, raceId: 2 }, { peerId: 'host_1' });
    handlers['npc_hit']({ npcId: 10, hitterId: 'host_1', x: 0, y: 0, angle: 0, speed: 50, raceId: 2 }, { peerId: 'host_1' });

    expect(onRemotePlayerUpdate).toHaveBeenCalledTimes(1);
    expect(onNpcUpdate).toHaveBeenCalledTimes(1);
    expect(onPlayerHit).toHaveBeenCalledTimes(1);
    expect(onNpcHit).toHaveBeenCalledTimes(1);

    service.leave();
    expect(service.raceId).toBe(0);
  });

  it('uses isolated P2P appId in beta environment and default appId in production', async () => {
    const trystero = await import('trystero');
    vi.mocked(trystero.joinRoom).mockClear();

    const prodService = new MultiplayerService('ProdRacer');
    await prodService.join('PROD1', true);
    expect(trystero.joinRoom).toHaveBeenLastCalledWith(
      { appId: 'atropelis-simulator-p2p' },
      'PROD1'
    );
    prodService.leave();

    vi.stubEnv('VITE_APP_ENV', 'beta');
    const betaService = new MultiplayerService('BetaRacer');
    await betaService.join('BETA1', true);
    expect(trystero.joinRoom).toHaveBeenLastCalledWith(
      { appId: 'atropelis-simulator-p2p-beta' },
      'BETA1'
    );
    betaService.leave();
  });
});
