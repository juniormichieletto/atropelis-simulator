import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { GameCanvas } from '../GameCanvas';
import { Entity, EntityManager } from '../Entities';
import { TileMap } from '../TileMap';
import { getPlayerSpawnPoint } from '../SpawnPoints';
import { soundService } from '../../../services/SoundService';
import { LocalStorageService } from '../../../services/LocalStorageService';
import type { MultiplayerService, MultiplayerEventCallback } from '../../../services/MultiplayerService';

describe('GameCanvas Multiplayer Mode', () => {
  let mockMpService: Partial<MultiplayerService>;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    mockMpService = {
      roomId: 'RACE99',
      myId: 'local-pilot-id',
      myName: 'SPEED_DEVIL',
      myColor: '#ff2a85',
      isHost: true,
      getConnectedPeers: vi.fn(() => []),
      setCallbacks: vi.fn(),
      sendPlayerUpdate: vi.fn(),
      sendNpcUpdate: vi.fn(),
      sendHit: vi.fn(),
      sendNpcHit: vi.fn(),
      broadcastHit: vi.fn(),
      startGame: vi.fn(),
      leave: vi.fn(),
      getPing: vi.fn().mockResolvedValue(42),
      getMyColor: vi.fn(() => '#ff2a85'),
      getMySpawnIndex: vi.fn(() => 0),
      getSpawnSeed: vi.fn(() => 12345),
    };
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders multiplayer HUD elements and live score board', () => {
    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    expect(screen.getByText('ONLINE P2P')).toBeInTheDocument();
    expect(screen.getByText(/SALA: RACE99/i)).toBeInTheDocument();
    expect(screen.getByText('PLACAR AO VIVO')).toBeInTheDocument();
    expect(screen.getByText(/SPEED_DEVIL \(VOCÊ\)/i)).toBeInTheDocument();
    expect(screen.getByText(/RANK #1/i)).toBeInTheDocument();
    expect(screen.getByText('SAIR')).toBeInTheDocument();
    expect(screen.getByText(/📶/)).toBeInTheDocument();
  });

  it('NEVER pauses on blur or visibilitychange when in multiplayer mode', () => {
    const pauseMusicSpy = vi.spyOn(soundService, 'pauseBackgroundMusic');

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // Simulate tab blur / hidden
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => {
      window.dispatchEvent(new Event('blur'));
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // In multiplayer mode, pauseBackgroundMusic should NEVER be called!
    expect(pauseMusicSpy).not.toHaveBeenCalled();

    delete (document as unknown as { hidden?: boolean }).hidden;
  });

  it('saves multiplayer score on timer expiration and displays final results overlay', () => {
    const onGameOverMock = vi.fn();
    const onBackToMenuMock = vi.fn();

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={onGameOverMock}
        onBackToMenu={onBackToMenuMock}
      />
    );

    // Advance time by 61 seconds so wall-clock timer reaches 0
    act(() => {
      vi.advanceTimersByTime(61000);
    });

    // Check that multiplayer results modal appeared
    expect(screen.getByText('FIM DA CORRIDA!')).toBeInTheDocument();
    expect(screen.getByText(/🏆 1º LUGAR! CAMPEÃO!/i)).toBeInTheDocument();
    expect(screen.getByText(/PLACAR MULTIPLAYER • SALA RACE99/i)).toBeInTheDocument();

    // Verify multiplayer score was saved to multiplayer storage
    const mpScores = LocalStorageService.getMultiplayerScores();
    expect(mpScores.length).toBe(1);
    expect(mpScores[0].rank).toBe(1);

    // Solo scores must remain empty!
    expect(LocalStorageService.getScores().length).toBe(0);

    // Click "VOLTAR AO MENU"
    fireEvent.click(screen.getByText('VOLTAR AO MENU'));
    expect(mockMpService.leave).toHaveBeenCalledTimes(1);
    expect(onBackToMenuMock).toHaveBeenCalledTimes(1);
  });

  it('allows the host to start a rematch directly from the final results screen without leaving the room', () => {
    const onRematchMock = vi.fn();
    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.setCallbacks = vi.fn((cbs) => {
      registeredCallbacks = cbs;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
        onRematch={onRematchMock}
      />
    );

    act(() => {
      vi.advanceTimersByTime(61000);
    });

    const playAgainBtn = screen.getByRole('button', { name: /JOGAR NOVAMENTE/i });
    expect(playAgainBtn).toBeInTheDocument();

    fireEvent.click(playAgainBtn);
    expect(mockMpService.startGame).toHaveBeenCalledTimes(1);
    expect(mockMpService.leave).not.toHaveBeenCalled();

    act(() => {
      registeredCallbacks?.onGameStarted?.();
    });
    expect(onRematchMock).toHaveBeenCalledTimes(1);
  });

  it('shows waiting message for guests on the final results screen and triggers rematch when host restarts', () => {
    const onRematchMock = vi.fn();
    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.isHost = false;
    mockMpService.setCallbacks = vi.fn((cbs) => {
      registeredCallbacks = cbs;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
        onRematch={onRematchMock}
      />
    );

    act(() => {
      vi.advanceTimersByTime(61000);
    });

    expect(screen.queryByRole('button', { name: /JOGAR NOVAMENTE/i })).not.toBeInTheDocument();
    expect(screen.getByText(/AGUARDANDO O HOST INICIAR NOVA CORRIDA/i)).toBeInTheDocument();

    act(() => {
      registeredCallbacks?.onGameStarted?.();
    });
    expect(onRematchMock).toHaveBeenCalledTimes(1);
    expect(mockMpService.leave).not.toHaveBeenCalled();
  });

  it('finalizes and saves guest score before remounting if rematch starts before timer expires', () => {
    const onRematchMock = vi.fn();
    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.isHost = false;
    mockMpService.setCallbacks = vi.fn((cbs) => {
      registeredCallbacks = cbs;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
        onRematch={onRematchMock}
      />
    );

    // Host starts rematch while guest's local timer has not hit 0 yet
    act(() => {
      registeredCallbacks?.onGameStarted?.();
    });

    expect(LocalStorageService.getMultiplayerScores().length).toBe(1);
    expect(onRematchMock).toHaveBeenCalledTimes(1);
  });

  it('stops background music, freezes game loop, and ignores input/hits when match time expires', () => {
    const stopMusicSpy = vi.spyOn(soundService, 'stopBackgroundMusic');
    const resumeMusicSpy = vi.spyOn(soundService, 'resumeBackgroundMusic');
    const playHitSpy = vi.spyOn(soundService, 'playHitSound');

    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.setCallbacks = vi.fn((cbs) => {
      registeredCallbacks = cbs;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // End match
    act(() => {
      vi.advanceTimersByTime(61000);
    });

    // 1. Music must be completely stopped
    expect(stopMusicSpy).toHaveBeenCalled();

    // 2. Clicking, typing, or touching during results screen must NOT resume music or game loop
    fireEvent.click(window);
    fireEvent.keyDown(window, { key: 'w', code: 'KeyW' });
    fireEvent.touchStart(window, { touches: [{ clientX: 200, clientY: 200 }] });
    expect(resumeMusicSpy).not.toHaveBeenCalled();

    // 3. Incoming remote player hit events after race ended must NOT play crash sound
    if (registeredCallbacks?.onPlayerHit) {
      registeredCallbacks.onPlayerHit('remote-peer-id');
    }
    expect(playHitSpy).not.toHaveBeenCalled();
  });

  it('keeps disconnected player score frozen until game end and preserves their standing', () => {
    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.setCallbacks = vi.fn((cbs) => {
      registeredCallbacks = cbs;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // 1. Remote player joins and scores 75 points
    act(() => {
      registeredCallbacks?.onRemotePlayerUpdate?.({
        id: 'peer_rival',
        name: 'RivalChampion',
        color: '#00e5ff',
        x: 500,
        y: 600,
        angle: 0,
        speed: 150,
        steerVisual: 0,
        isBraking: false,
        score: 75,
        timestamp: Date.now(),
      });
    });

    expect(screen.getByText(/RivalChampion/i)).toBeInTheDocument();
    expect(screen.getByText('75')).toBeInTheDocument();

    // 2. Remote player disconnects
    act(() => {
      registeredCallbacks?.onPeerLeave?.('peer_rival');
    });

    // Score remains frozen at 75 on live leaderboard with [OFF] status
    expect(screen.getByText('75')).toBeInTheDocument();
    expect(screen.getByText(/RivalChampion \[OFF\]/i)).toBeInTheDocument();

    // 3. Race ends
    act(() => {
      vi.advanceTimersByTime(61000);
    });

    // 4. Disconnected player must be present in the final standings with 75 points
    expect(screen.getByText(/FIM DA CORRIDA!/i)).toBeInTheDocument();
    expect(screen.getByText(/RivalChampion \(DESCONECTADO\)/i)).toBeInTheDocument();
    expect(screen.getByText('75 PTS')).toBeInTheDocument();

    // Local player had 0 points, so local player rank is #2 out of 2 racers
    expect(screen.getByText(/2º LUGAR/i)).toBeInTheDocument();

    const mpScores = LocalStorageService.getMultiplayerScores();
    expect(mpScores[0].rank).toBe(2);
    expect(mpScores[0].playersCount).toBe(2);
  });

  it('renders orientation button and handles horizontal mode toggle and rotate prompt', async () => {
    // Simulate portrait orientation: height > width
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 360 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 740 });

    const requestFullscreenMock = vi.fn().mockResolvedValue(undefined);
    document.documentElement.requestFullscreen = requestFullscreenMock;

    const lockMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.screen, 'orientation', {
      value: {
        lock: lockMock,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
      writable: true,
    });

    render(<GameCanvas onGameOver={vi.fn()} />);

    const orientationBtn = screen.getByTitle(/Alternar Orientação Horizontal/i);
    expect(orientationBtn).toBeInTheDocument();

    // Clicking orientation button in portrait shows the rotate prompt overlay
    await act(async () => {
      fireEvent.click(orientationBtn);
    });

    expect(requestFullscreenMock).toHaveBeenCalled();
    expect(screen.getByText('MODO HORIZONTAL')).toBeInTheDocument();
    expect(screen.getByText(/Gire o seu celular para a posição horizontal/i)).toBeInTheDocument();

    // Dismiss with ENTENDI button
    fireEvent.click(screen.getByRole('button', { name: /ENTENDI/i }));
    expect(screen.queryByText('MODO HORIZONTAL')).not.toBeInTheDocument();

    // Open again
    await act(async () => {
      fireEvent.click(orientationBtn);
    });
    expect(screen.getByText('MODO HORIZONTAL')).toBeInTheDocument();

    // Now simulate user rotating phone into landscape: width > height
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 740 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 360 });

    act(() => {
      fireEvent(window, new Event('orientationchange'));
      vi.advanceTimersByTime(350);
    });

    // Rotate prompt is automatically dismissed
    expect(screen.queryByText('MODO HORIZONTAL')).not.toBeInTheDocument();
  });

  it('handles remote NPC sync and processes onNpcHit events', () => {
    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.isHost = false; // Guest client
    mockMpService.setCallbacks = vi.fn((callbacks) => {
      registeredCallbacks = callbacks;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    expect(registeredCallbacks).not.toBeNull();

    // Host sends 2 NPCs to the guest
    act(() => {
      registeredCallbacks?.onNpcUpdate?.([
        {
          id: 101,
          type: 'CAR',
          x: 500,
          y: 850,
          z: 0,
          angle: 0,
          speed: 80,
          isHit: false,
          color: '#e74c3c',
        },
        {
          id: 102,
          type: 'PERSON',
          x: 520,
          y: 860,
          z: 0,
          angle: 0,
          speed: 35,
          isHit: false,
          color: '#FF9F43',
        },
      ]);
    });

    // Remote hit arrives for NPC 101
    const playHitSpy = vi.spyOn(soundService, 'playHitSound');
    act(() => {
      registeredCallbacks?.onNpcHit?.(101, 'other-player-id', {
        x: 500,
        y: 850,
        angle: 0,
        speed: 100,
      });
    });

    expect(playHitSpy).toHaveBeenCalledWith('CAR');

    // Host updates list with only 1 NPC remaining (101 was destroyed)
    act(() => {
      registeredCallbacks?.onNpcUpdate?.([
        {
          id: 102,
          type: 'PERSON',
          x: 525,
          y: 860,
          z: 0,
          angle: 0,
          speed: 35,
          isHit: false,
          color: '#FF9F43',
        },
      ]);
    });
  });

  it('awards +20 points and triggers sound/shake when colliding with another player in multiplayer', () => {
    vi.spyOn(EntityManager.prototype, 'initMultiplayer').mockImplementation(() => {});
    vi.spyOn(EntityManager.prototype, 'spawnRushWave').mockImplementation(() => {});
    let animationCallback: ((time: number) => void) | null = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });

    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.setCallbacks = vi.fn((callbacks) => {
      registeredCallbacks = callbacks;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // Initial score is 0
    expect(screen.getByText(/RANK #1/i)).toBeInTheDocument();
    expect(screen.getByText(/0 PTS/i)).toBeInTheDocument();

    const spawn = getPlayerSpawnPoint(0, 12345);

    // Run frames past 1.8s launch countdown + 2.5s initial grace cooldown (46 frames x 0.1s = 4.6s)
    let t = 1000;
    act(() => {
      if (animationCallback) {
        animationCallback(t);
        for (let i = 0; i < 46; i++) {
          t += 100;
          animationCallback(t);
        }
      }
    });

    const calls = (mockMpService.sendPlayerUpdate as ReturnType<typeof vi.fn>).mock.calls;
    const prevSent = calls.at(-2)?.[0] as { x: number; y: number; angle: number } | undefined;
    const lastSent = calls.at(-1)?.[0] as { x: number; y: number; angle: number } | undefined;
    const stepDx = prevSent && lastSent ? lastSent.x - prevSent.x : 0;
    const stepDy = prevSent && lastSent ? lastSent.y - prevSent.y : 0;

    // Spawn a remote peer directly in the player's next frame path
    act(() => {
      registeredCallbacks?.onRemotePlayerUpdate?.({
        id: 'peer_target',
        name: 'RivalRacer',
        color: '#00e5ff',
        x: (lastSent?.x ?? spawn.x) + stepDx,
        y: (lastSent?.y ?? spawn.y) + stepDy,
        angle: lastSent?.angle ?? spawn.angle,
        speed: 50,
        steerVisual: 0,
        isBraking: false,
        score: 0,
        timestamp: Date.now(),
      });
    });

    // Step two frames so the collision triggers regardless of rAF re-registration
    const scoreBeforeHit = parseInt(
      screen.getByText(/PTS/i).textContent?.replace(/[^-\d]/g, '') || '0',
      10
    );

    act(() => {
      if (animationCallback) {
        t += 100;
        animationCallback(t);
        t += 100;
        animationCallback(t);
      }
    });

    // Send hit must have been dispatched to peer_target
    expect(mockMpService.sendHit).toHaveBeenCalledWith('peer_target');

    // Local player score received +20 PTS bonus for bumping rival
    const expectedScore = scoreBeforeHit + 20;
    expect(screen.getByText(new RegExp(`${expectedScore} PTS`, 'i'))).toBeInTheDocument();
  });

  it('only plays hit sound for onPlayerHit when local player is the target and skips controls overlay in multiplayer', () => {
    const playHitSpy = vi.spyOn(soundService, 'playHitSound');
    let registeredCallbacks: MultiplayerEventCallback | null = null;
    mockMpService.setCallbacks = vi.fn((callbacks) => {
      registeredCallbacks = callbacks;
    });

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // Controls overlay should not block multiplayer start
    expect(screen.queryByText('TOP GEAR 3000 MODE')).not.toBeInTheDocument();

    // Hit between two other peers should be ignored locally
    act(() => {
      registeredCallbacks?.onPlayerHit?.('peer_a', 'peer_b');
    });
    expect(playHitSpy).not.toHaveBeenCalled();

    // Hit targeting local player triggers crash sound
    act(() => {
      registeredCallbacks?.onPlayerHit?.('peer_a', 'local-pilot-id');
    });
    expect(playHitSpy).toHaveBeenCalledWith('CAR');
  });

  it('toggles audio mute button, supports 2-finger touch braking, and aborts solo runs without saving score', () => {
    const onGameOverMock = vi.fn();
    const onBackToMenuMock = vi.fn();

    render(<GameCanvas onGameOver={onGameOverMock} onBackToMenu={onBackToMenuMock} />);

    // 1. Mute button toggles between unmuted and muted
    const muteBtn = screen.getByRole('button', { name: /Alternar Áudio/i });
    expect(muteBtn.textContent).toBe('🔊');
    fireEvent.click(muteBtn);
    expect(muteBtn.textContent).toBe('🔇');
    expect(soundService.isMuted()).toBe(true);
    fireEvent.click(muteBtn);
    expect(muteBtn.textContent).toBe('🔊');
    expect(soundService.isMuted()).toBe(false);

    // 2. Two-finger touch braking triggers without errors and clears on touchEnd
    fireEvent.touchStart(window, {
      touches: [
        { clientX: 200, clientY: 300 },
        { clientX: 600, clientY: 300 },
      ],
    });
    fireEvent.touchMove(window, {
      touches: [
        { clientX: 220, clientY: 300 },
        { clientX: 620, clientY: 300 },
      ],
    });
    fireEvent.touchEnd(window, { touches: [] });

    // 3. ABORT returns to menu via onBackToMenu without invoking onGameOver
    fireEvent.click(screen.getByRole('button', { name: 'ABORT' }));
    expect(onBackToMenuMock).toHaveBeenCalledTimes(1);
    expect(onGameOverMock).not.toHaveBeenCalled();
  });

  it('allows driving through water at reduced speed without triggering a wall hit', () => {
    let animationCallback: ((time: number) => void) | null = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    const playHitSpy = vi.spyOn(soundService, 'playHitSound');
    vi.spyOn(TileMap.prototype, 'isWater').mockReturnValue(true);

    const { container } = render(<GameCanvas onGameOver={vi.fn()} />);

    // Dismiss controls overlay -> starts 1.8s countdown
    fireEvent.keyDown(window, { code: 'KeyW', key: 'w' });

    const speedSpan = container.querySelector('.hud-item.speed .tach-row span:last-child');
    let t = 1000;
    act(() => {
      if (animationCallback) {
        animationCallback(t);
        // First 1.2s is still in countdown -> car stays stationary
        for (let i = 0; i < 12; i++) {
          t += 100;
          animationCallback(t);
        }
      }
    });
    expect(parseInt(speedSpan?.textContent || '0', 10)).toBe(0);

    // Advance past remaining countdown and drive through water
    act(() => {
      if (animationCallback) {
        for (let i = 0; i < 38; i++) {
          t += 100;
          animationCallback(t);
        }
      }
    });

    // Wall hit sound must never fire solely from being on water
    expect(playHitSpy).not.toHaveBeenCalledWith('WALL');

    // Speed on HUD must stay capped at <= 45% of cruising speed (~44 KM/H)
    const kmh = parseInt(speedSpan?.textContent || '0', 10);
    expect(kmh).toBeGreaterThan(0);
    expect(kmh).toBeLessThanOrEqual(45);
  });

  it('triggers entity collisions properly when phone is rotated to mobile landscape (H < 520)', () => {
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 740 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 310 });

    let animationCallback: ((time: number) => void) | null = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });

    const playHitSpy = vi.spyOn(soundService, 'playHitSound');
    let spawnedTarget = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!spawnedTarget) {
        spawnedTarget = true;
        const moto = new Entity(530, 850, 'MOTORCYCLE');
        moto.speed = 0;
        moto.angle = 0;
        this.entities.push(moto);
      }
    });

    try {
      render(<GameCanvas onGameOver={vi.fn()} />);

      // Dismiss controls overlay -> starts 1.8s launch countdown, then release W for a standard launch
      fireEvent.keyDown(window, { code: 'KeyW', key: 'w' });
      fireEvent.keyUp(window, { code: 'KeyW', key: 'w' });

      let t = 1000;
      act(() => {
        if (animationCallback) {
          animationCallback(t);
          // Advance past 1.8s countdown (19 frames x 100ms = 1.9s)
          for (let i = 0; i < 19; i++) {
            t += 100;
            animationCallback(t);
          }
          // Drive forward into the motorcycle
          for (let i = 0; i < 15; i++) {
            t += 50;
            animationCallback(t);
          }
        }
      });

      expect(playHitSpy).toHaveBeenCalledWith('MOTORCYCLE');
      expect(screen.getByText('SCORE: 5')).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: origH });
    }
  });
});

describe('GameCanvas Solo Mode - Part 1 UX & Loop', () => {
  let animationCallback: ((time: number) => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    animationCallback = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    delete (document as unknown as { hidden?: boolean }).hidden;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const stepFrames = (startTime: number, count: number, stepMs: number = 100) => {
    let t = startTime;
    act(() => {
      if (!animationCallback) return;
      animationCallback(t);
      for (let i = 0; i < count; i++) {
        t += stepMs;
        animationCallback(t);
      }
    });
    return t;
  };

  it('keeps the controls overlay open indefinitely until user clicks or presses a control key', () => {
    render(<GameCanvas onGameOver={vi.fn()} />);
    expect(screen.getByText('TOP GEAR 3000 MODE')).toBeInTheDocument();

    // Waiting 10s must NOT auto-dismiss the controls card
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(screen.getByText('TOP GEAR 3000 MODE')).toBeInTheDocument();
    expect(screen.getByText(/TIME: 1:00/i)).toBeInTheDocument();

    // Clicking the overlay dismisses it and starts the countdown at 3
    fireEvent.click(screen.getByText('TOP GEAR 3000 MODE'));
    expect(screen.queryByText('TOP GEAR 3000 MODE')).not.toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('runs the 3-2-1-GO! launch countdown with audio beeps and holds the timer until GO!', () => {
    const beepSpy = vi.spyOn(soundService, 'playCountdownBeep');

    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(beepSpy).toHaveBeenCalledTimes(1);
    expect(beepSpy).toHaveBeenLastCalledWith(false);

    // 0.7s elapsed -> digit 2
    let t = stepFrames(1000, 7, 100);
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(beepSpy).toHaveBeenCalledTimes(2);
    expect(beepSpy).toHaveBeenLastCalledWith(false);

    // Timer must stay frozen at 1:00 during countdown
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText(/TIME: 1:00/i)).toBeInTheDocument();

    // +0.6s -> digit 1
    t = stepFrames(t, 6, 100);
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(beepSpy).toHaveBeenCalledTimes(3);
    expect(beepSpy).toHaveBeenLastCalledWith(false);

    // +0.6s -> GO!
    t = stepFrames(t, 6, 100);
    expect(screen.getByText('GO!')).toBeInTheDocument();
    expect(beepSpy).toHaveBeenCalledTimes(4);
    expect(beepSpy).toHaveBeenLastCalledWith(true);

    // Timer now counts down normally after GO!
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText(/TIME: 0:58/i)).toBeInTheDocument();

    // After 0.65s banner clears
    stepFrames(t, 7, 100);
    expect(screen.queryByText('GO!')).not.toBeInTheDocument();
  });

  it('triggers Turbo Start only when holding throttle during the 1 -> GO! transition', () => {
    const turboSpy = vi.spyOn(soundService, 'playTurboStartSound');

    // Case 1: Normal launch (no throttle held)
    const { unmount } = render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    stepFrames(1000, 20, 100);
    expect(turboSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(61000);
    });
    expect(screen.getByText('NÃO')).toBeInTheDocument();
    unmount();

    // Case 2: Turbo Start (holding W during transition to GO!)
    turboSpy.mockClear();
    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    fireEvent.keyDown(window, { code: 'KeyW', key: 'w' });
    stepFrames(2000, 20, 100);
    expect(turboSpy).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(61000);
    });
    expect(screen.getByText('SIM ⚡')).toBeInTheDocument();
  });

  it('supports manual pause via Esc, P, and pause button without saving score on restart or menu exit', () => {
    const onRematchMock = vi.fn();
    const onBackToMenuMock = vi.fn();
    const pauseMusicSpy = vi.spyOn(soundService, 'pauseBackgroundMusic');
    const resumeMusicSpy = vi.spyOn(soundService, 'resumeBackgroundMusic');

    render(
      <GameCanvas
        onGameOver={vi.fn()}
        onRematch={onRematchMock}
        onBackToMenu={onBackToMenuMock}
        skipControlsOverlay
      />
    );

    // Finish countdown so timer can run
    stepFrames(1000, 20, 100);

    // Pause via Escape
    fireEvent.keyDown(window, { code: 'Escape', key: 'Escape' });
    expect(screen.getByText('JOGO PAUSADO')).toBeInTheDocument();
    expect(pauseMusicSpy).toHaveBeenCalledTimes(1);

    // Timer must stay frozen while manually paused
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText(/TIME: 1:00/i)).toBeInTheDocument();

    // Tab switch hide/show must NOT unpause a manual pause
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(screen.getByText('JOGO PAUSADO')).toBeInTheDocument();
    expect(resumeMusicSpy).not.toHaveBeenCalled();

    // Click CONTINUAR to resume
    fireEvent.click(screen.getByRole('button', { name: 'CONTINUAR' }));
    expect(screen.queryByText('JOGO PAUSADO')).not.toBeInTheDocument();
    expect(resumeMusicSpy).toHaveBeenCalledTimes(1);

    // Pause via P key and restart without saving score
    fireEvent.keyDown(window, { code: 'KeyP', key: 'p' });
    expect(screen.getByText('JOGO PAUSADO')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'REINICIAR' }));
    expect(onRematchMock).toHaveBeenCalledTimes(1);
    expect(LocalStorageService.getScores()).toHaveLength(0);

    // Resume via pause button, pause again via pause button, and return to menu without saving score
    fireEvent.click(screen.getByRole('button', { name: 'Pausar Jogo' }));
    expect(screen.queryByText('JOGO PAUSADO')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar Jogo' }));
    expect(screen.getByText('JOGO PAUSADO')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'VOLTAR AO MENU' }));
    expect(onBackToMenuMock).toHaveBeenCalledTimes(1);
    expect(LocalStorageService.getScores()).toHaveLength(0);
  });

  it('never pauses on Esc or P and hides the pause button in multiplayer mode', () => {
    const mockMp: Partial<MultiplayerService> = {
      roomId: 'NOPAUSE',
      myId: 'p_local',
      myName: 'RACER',
      myColor: '#00e5ff',
      isHost: true,
      getConnectedPeers: vi.fn(() => []),
      setCallbacks: vi.fn(),
      sendPlayerUpdate: vi.fn(),
      sendNpcUpdate: vi.fn(),
      sendHit: vi.fn(),
      sendNpcHit: vi.fn(),
      startGame: vi.fn(),
      leave: vi.fn(),
      getPing: vi.fn().mockResolvedValue(20),
      getMyColor: vi.fn(() => '#00e5ff'),
      getMySpawnIndex: vi.fn(() => 0),
      getSpawnSeed: vi.fn(() => 99),
    };

    render(
      <GameCanvas
        multiplayerService={mockMp as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: 'Pausar Jogo' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { code: 'Escape', key: 'Escape' });
    fireEvent.keyDown(window, { code: 'KeyP', key: 'p' });
    expect(screen.queryByText('JOGO PAUSADO')).not.toBeInTheDocument();
  });

  it('shows live BEST score on the HUD and plays new-record chime exactly once when broken mid-run', () => {
    LocalStorageService.saveName('ACE');
    LocalStorageService.saveScore(3);

    const recordSpy = vi.spyOn(soundService, 'playNewRecordSound');
    let spawned = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!spawned) {
        spawned = true;
        const moto = new Entity(530, 850, 'MOTORCYCLE');
        moto.speed = 0;
        moto.angle = 0;
        const person = new Entity(590, 850, 'PERSON');
        person.speed = 0;
        person.angle = 0;
        this.entities.push(moto, person);
      }
    });

    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    expect(screen.getByText('BEST: 3')).toBeInTheDocument();

    stepFrames(1000, 35, 100);

    expect(screen.getByText('★ NEW BEST!')).toBeInTheDocument();
    expect(recordSpy).toHaveBeenCalledTimes(1);
  });

  it('displays Solo Results modal with stats, grade, record status, and rematch shortcuts without double-saving', () => {
    LocalStorageService.saveName('CHAMP');
    LocalStorageService.saveScore(2);

    const onRematchMock = vi.fn();
    const onBackToMenuMock = vi.fn();
    const stopMusicSpy = vi.spyOn(soundService, 'stopBackgroundMusic');
    const resumeMusicSpy = vi.spyOn(soundService, 'resumeBackgroundMusic');

    let spawned = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!spawned) {
        spawned = true;
        const bike = new Entity(530, 850, 'BIKE');
        bike.speed = 0;
        bike.angle = 0;
        const moto = new Entity(560, 850, 'MOTORCYCLE');
        moto.speed = 0;
        moto.angle = 0;
        this.entities.push(bike, moto);
      }
    });

    const { unmount } = render(
      <GameCanvas
        onGameOver={vi.fn()}
        onRematch={onRematchMock}
        onBackToMenu={onBackToMenuMock}
        skipControlsOverlay
      />
    );

    // Step past countdown and hit targets
    stepFrames(1000, 35, 100);

    // Finish the 60s run
    act(() => {
      vi.advanceTimersByTime(61000);
    });

    expect(screen.getByText('FIM DA CORRIDA!')).toBeInTheDocument();
    expect(screen.getByText(/🏆 NOVO RECORDE!/i)).toBeInTheDocument();
    expect(screen.getByText(/NOTA [SABCD]/)).toBeInTheDocument();
    expect(screen.getByText('PEDESTRES')).toBeInTheDocument();
    expect(screen.getByText('BIKES')).toBeInTheDocument();
    expect(screen.getByText('MOTOS')).toBeInTheDocument();
    expect(screen.getByText('CARROS')).toBeInTheDocument();
    expect(screen.getByText('MAIOR COMBO')).toBeInTheDocument();
    expect(screen.getByText('TURBO START')).toBeInTheDocument();

    // Score saved exactly once (1 previous + 1 new = 2 total), MP scores empty
    expect(LocalStorageService.getScores()).toHaveLength(2);
    expect(LocalStorageService.getMultiplayerScores()).toHaveLength(0);

    // Music stopped and clicking canvas does not resume it
    expect(stopMusicSpy).toHaveBeenCalled();
    fireEvent.mouseDown(window, { clientX: 200, clientY: 200 });
    expect(resumeMusicSpy).not.toHaveBeenCalled();

    // Enter, Space, and rematch button all call onRematch
    fireEvent.keyDown(window, { code: 'Enter', key: 'Enter' });
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    fireEvent.click(screen.getByRole('button', { name: /JOGAR NOVAMENTE/i }));
    expect(onRematchMock).toHaveBeenCalledTimes(3);

    // Back to Menu does NOT save a duplicate score
    fireEvent.click(screen.getByRole('button', { name: 'VOLTAR AO MENU' }));
    expect(onBackToMenuMock).toHaveBeenCalledTimes(1);
    expect(LocalStorageService.getScores()).toHaveLength(2);
    unmount();

    // When score does NOT beat previous best, show RECORDE ANTERIOR
    LocalStorageService.clearScores();
    LocalStorageService.saveScore(50);
    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    stepFrames(5000, 20, 100);
    act(() => {
      vi.advanceTimersByTime(61000);
    });
    expect(screen.getByText('RECORDE ANTERIOR: 50 PTS')).toBeInTheDocument();
    expect(screen.queryByText(/🏆 NOVO RECORDE!/i)).not.toBeInTheDocument();
    expect(screen.getByText('MOTORISTA DE DOMINGO')).toBeInTheDocument();
  });
});

describe('GameCanvas Part 2 - Combo HUD, Multipliers, Audio & Tactical Radar', () => {
  let animationCallback: ((time: number) => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    animationCallback = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const stepFrames = (startTime: number, count: number, stepMs: number = 50) => {
    let t = startTime;
    act(() => {
      if (!animationCallback) return;
      animationCallback(t);
      for (let i = 0; i < count; i++) {
        t += stepMs;
        animationCallback(t);
      }
    });
    return t;
  };

  it('scales real multipliers x1 -> x2 -> x3 -> x4 -> x5 OVERDRIVE with visible HUD and pentatonic playHitSound calls', () => {
    const playHitSpy = vi.spyOn(soundService, 'playHitSound');
    let nextBatchIdx = 0;
    const managerEntities: Entity[] = [];
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (nextBatchIdx === 0) {
        nextBatchIdx = 1;
        // 11 stationary PERSON targets spaced along the road ahead (+1 base each)
        // Expected totals:
        // hit 1 (x1): +1  -> 1
        // hit 2 (x2): +2  -> 3
        // hit 3 (x2): +2  -> 5
        // hit 4 (x3): +3  -> 8
        // hit 5 (x3): +3  -> 11
        // hit 6 (x3): +3  -> 14
        // hit 7 (x4): +4  -> 18
        // hit 8 (x4): +4  -> 22
        // hit 9 (x4): +4  -> 26
        // hit 10 (x4): +4 -> 30
        // hit 11 (x5 OVERDRIVE): +5 -> 35
        for (let i = 0; i < 11; i++) {
          const p = new Entity(520 + i * 28, 850, 'PERSON');
          p.speed = 0;
          p.angle = 0;
          managerEntities.push(p);
          this.entities.push(p);
        }
      }
    });

    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    expect(screen.queryByTestId('combo-hud')).not.toBeInTheDocument();

    // Advance past 1.8s countdown and sweep through all 11 pedestrians
    let t = stepFrames(1000, 20, 100);
    t = stepFrames(t, 44, 50);

    // Verify combo HUD reached x5 OVERDRIVE and exact multiplied score
    const comboHud = screen.getByTestId('combo-hud');
    expect(comboHud).toHaveClass('is-overdrive');
    expect(comboHud).toHaveTextContent('x5 OVERDRIVE');
    expect(comboHud).toHaveTextContent('11 HITS');
    expect(screen.getByText('SCORE: 35')).toBeInTheDocument();

    // Verify 1st hit uses single arg (compat) and subsequent hits pass combo count
    expect(playHitSpy).toHaveBeenCalledWith('PERSON');
    expect(playHitSpy).toHaveBeenCalledWith('PERSON', 2);
    expect(playHitSpy).toHaveBeenCalledWith('PERSON', 4);
    expect(playHitSpy).toHaveBeenCalledWith('PERSON', 7);
    expect(playHitSpy).toHaveBeenCalledWith('PERSON', 11);

    // After 3.0s with no new hits, combo decays and HUD hides
    stepFrames(t, 34, 100);
    expect(screen.queryByTestId('combo-hud')).not.toBeInTheDocument();
  });

  it('plays combo break sound on CAR hit only when combo >= 2, resets HUD, and applies -5 penalty', () => {
    const breakSpy = vi.spyOn(soundService, 'playComboBreakSound');

    // Scenario A: Hit a CAR with NO active combo -> NO combo break sound
    let phaseA = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!phaseA) {
        phaseA = true;
        const car = new Entity(530, 850, 'CAR');
        car.speed = 0;
        car.angle = 0;
        this.entities.push(car);
      }
    });

    const { unmount } = render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    let t = stepFrames(1000, 20, 100);
    stepFrames(t, 14, 50);

    expect(screen.getByText('SCORE: -5')).toBeInTheDocument();
    expect(breakSpy).not.toHaveBeenCalled();
    unmount();

    // Scenario B: Build combo >= 2 (PERSON + BIKE -> 1 + 4 = 5), then hit CAR -> -5 -> 0 and plays combo break
    let phaseB = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!phaseB) {
        phaseB = true;
        const p = new Entity(520, 850, 'PERSON');
        p.speed = 0;
        p.angle = 0;
        const b = new Entity(550, 850, 'BIKE');
        b.speed = 0;
        b.angle = 0;
        const car = new Entity(605, 850, 'CAR');
        car.speed = 0;
        car.angle = 0;
        this.entities.push(p, b, car);
      }
    });

    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    t = stepFrames(5000, 20, 100);
    stepFrames(t, 24, 50);

    expect(breakSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('combo-hud')).not.toBeInTheDocument();
    expect(screen.getByText('SCORE: 0')).toBeInTheDocument();
  });

  it('draws color-coded tactical radar blips (including pulsing motorcycle ring) and renders the radar legend', () => {
    const fillStylesSeen = new Set<string>();
    const strokeStylesSeen = new Set<string>();
    const getContextMock = vi.mocked(HTMLCanvasElement.prototype.getContext);
    const origImpl = getContextMock.getMockImplementation()!;
    const wrappedCtxs = new WeakSet<CanvasRenderingContext2D>();
    getContextMock.mockImplementation(function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      const ctx = origImpl.call(this, type as '2d', ...(args as []));
      if (ctx && type === '2d' && !wrappedCtxs.has(ctx as CanvasRenderingContext2D)) {
        const ctx2d = ctx as CanvasRenderingContext2D;
        wrappedCtxs.add(ctx2d);
        const origFill = ctx2d.fill.bind(ctx2d);
        const origStroke = ctx2d.stroke.bind(ctx2d);
        ctx2d.fill = () => {
          fillStylesSeen.add(String(ctx2d.fillStyle).toLowerCase());
          return origFill();
        };
        ctx2d.stroke = () => {
          strokeStylesSeen.add(String(ctx2d.strokeStyle).toLowerCase());
          return origStroke();
        };
      }
      return ctx;
    });

    try {
      let seeded = false;
      vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
        if (!seeded) {
          seeded = true;
          (['PERSON', 'BIKE', 'MOTORCYCLE', 'CAR'] as const).forEach((type, idx) => {
            const e = new Entity(1200 + idx * 120, 1200, type);
            e.speed = 0;
            e.angle = 0;
            this.entities.push(e);
          });
        }
      });

      render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);

      // Legend displays all 4 target markers
      const legend = screen.getByLabelText('Legenda do radar');
      expect(legend).toHaveTextContent('+1');
      expect(legend).toHaveTextContent('+2');
      expect(legend).toHaveTextContent('+5');
      expect(legend).toHaveTextContent('-5');

      // Advance past 1.8s countdown so entityManager spawns and renders radar minimap dots
      stepFrames(1000, 20, 100);

      expect(fillStylesSeen.has('#ff9f43')).toBe(true);
      expect(fillStylesSeen.has('#00e5ff')).toBe(true);
      expect(fillStylesSeen.has('#c77dff')).toBe(true);
      expect(fillStylesSeen.has('#ff2a55')).toBe(true);
      expect(Array.from(strokeStylesSeen).some((s) => s.includes('199') && s.includes('125'))).toBe(true);
    } finally {
      getContextMock.mockImplementation(origImpl);
    }
  });
});

describe('GameCanvas Part 3 - Competitive MP Balance, Takedowns, Guest Sync & Rush Waves', () => {
  let animationCallback: ((time: number) => void) | null = null;
  let mockMpService: Partial<MultiplayerService>;
  let registeredCallbacks: MultiplayerEventCallback | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    animationCallback = null;
    registeredCallbacks = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    mockMpService = {
      roomId: 'COMP33',
      myId: 'local-id',
      myName: 'LOCAL_ACE',
      myColor: '#ff2a85',
      isHost: true,
      getConnectedPeers: vi.fn(() => []),
      setCallbacks: vi.fn((cbs) => {
        registeredCallbacks = cbs;
      }),
      sendPlayerUpdate: vi.fn(),
      sendNpcUpdate: vi.fn(),
      sendHit: vi.fn(),
      sendNpcHit: vi.fn(),
      startGame: vi.fn(),
      leave: vi.fn(),
      getPing: vi.fn().mockResolvedValue(35),
      getMyColor: vi.fn(() => '#ff2a85'),
      getMySpawnIndex: vi.fn(() => 0),
      getSpawnSeed: vi.fn(() => 12345),
    };
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const stepFrames = (startTime: number, count: number, stepMs: number = 100) => {
    let t = startTime;
    act(() => {
      if (!animationCallback) return;
      animationCallback(t);
      for (let i = 0; i < count; i++) {
        t += stepMs;
        animationCallback(t);
      }
    });
    return t;
  };

  it('blocks head-on equal-speed farming and enforces 3s pair cooldown after a valid takedown', () => {
    vi.spyOn(EntityManager.prototype, 'initMultiplayer').mockImplementation(() => {});
    vi.spyOn(EntityManager.prototype, 'spawnRushWave').mockImplementation(() => {});

    const { unmount } = render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // Step past 1.8s countdown + 2.5s grace period
    const t = stepFrames(1000, 46, 100);
    const calls = (mockMpService.sendPlayerUpdate as ReturnType<typeof vi.fn>).mock.calls;
    const prevSent = calls.at(-2)?.[0] as { x: number; y: number; angle: number; speed: number };
    const lastSent = calls.at(-1)?.[0] as { x: number; y: number; angle: number; speed: number };
    const stepDx = lastSent.x - prevSent.x;
    const stepDy = lastSent.y - prevSent.y;

    // Equal-speed head-on rival directly ahead -> NO takedown awarded
    act(() => {
      registeredCallbacks?.onRemotePlayerUpdate?.({
        id: 'peer_headon',
        name: 'Mirror',
        color: '#00e5ff',
        x: lastSent.x + stepDx,
        y: lastSent.y + stepDy,
        angle: lastSent.angle + Math.PI,
        speed: lastSent.speed,
        steerVisual: 0,
        isBraking: false,
        score: 0,
        timestamp: Date.now(),
      });
    });

    stepFrames(t, 2, 100);
    expect(mockMpService.sendHit).not.toHaveBeenCalled();
    expect(screen.getByText('0 PTS')).toBeInTheDocument();

    // Fresh match mount to test valid rear-end takedown and pair cooldown cleanly
    unmount();
    (mockMpService.sendPlayerUpdate as ReturnType<typeof vi.fn>).mockClear();
    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    let t2 = stepFrames(5000, 46, 100);
    const callsAfter = (mockMpService.sendPlayerUpdate as ReturnType<typeof vi.fn>).mock.calls;
    const prevAfter = callsAfter.at(-2)?.[0] as {
      x: number;
      y: number;
    };
    const lastAfter = callsAfter.at(-1)?.[0] as {
      x: number;
      y: number;
      angle: number;
    };
    act(() => {
      registeredCallbacks?.onRemotePlayerUpdate?.({
        id: 'peer_rear',
        name: 'Slowpoke',
        color: '#00f5d4',
        x: lastAfter.x + (lastAfter.x - prevAfter.x),
        y: lastAfter.y + (lastAfter.y - prevAfter.y),
        angle: lastAfter.angle,
        speed: 40,
        steerVisual: 0,
        isBraking: false,
        score: 0,
        timestamp: Date.now(),
      });
    });

    t2 = stepFrames(t2, 2, 100);
    expect(mockMpService.sendHit).toHaveBeenCalledTimes(1);
    expect(mockMpService.sendHit).toHaveBeenLastCalledWith('peer_rear');
    expect(screen.getByText('20 PTS')).toBeInTheDocument();

    // Re-colliding within pair cooldown must NOT award another +20
    stepFrames(t2, 2, 100);
    expect(mockMpService.sendHit).toHaveBeenCalledTimes(1);
    expect(screen.getByText('20 PTS')).toBeInTheDocument();
  });

  it('awards +30 BOUNTY when taking down the #1 leader, shows crown on live leaderboard, and drops rival score on -5', () => {
    vi.spyOn(EntityManager.prototype, 'initMultiplayer').mockImplementation(() => {});
    vi.spyOn(EntityManager.prototype, 'spawnRushWave').mockImplementation(() => {});

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    let t = stepFrames(1000, 46, 100);
    const calls = (mockMpService.sendPlayerUpdate as ReturnType<typeof vi.fn>).mock.calls;
    const prevSent = calls.at(-2)?.[0] as { x: number; y: number };
    const lastSent = calls.at(-1)?.[0] as { x: number; y: number; angle: number };

    // Rival leads with 25 PTS -> crown appears
    act(() => {
      registeredCallbacks?.onRemotePlayerUpdate?.({
        id: 'peer_king',
        name: 'LeaderAce',
        color: '#ffbe0b',
        x: lastSent.x + 500,
        y: lastSent.y,
        angle: lastSent.angle,
        speed: 40,
        steerVisual: 0,
        isBraking: false,
        score: 25,
        timestamp: Date.now(),
      });
    });
    expect(screen.getByText(/👑 LeaderAce/i)).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();

    // Rival drops to 20 PTS after hitting a traffic car (-5 bug fixed!)
    act(() => {
      registeredCallbacks?.onRemotePlayerUpdate?.({
        id: 'peer_king',
        name: 'LeaderAce',
        color: '#ffbe0b',
        x: lastSent.x + (lastSent.x - prevSent.x),
        y: lastSent.y + (lastSent.y - prevSent.y),
        angle: lastSent.angle,
        speed: 40,
        steerVisual: 0,
        isBraking: false,
        score: 20,
        timestamp: Date.now(),
      });
    });
    expect(screen.getByText('20')).toBeInTheDocument();

    // Rear-end takedown on leader grants +30 BOUNTY!
    t = stepFrames(t, 2, 100);
    expect(mockMpService.sendHit).toHaveBeenCalledWith('peer_king');
    expect(screen.getByText('30 PTS')).toBeInTheDocument();
    expect(t).toBeGreaterThan(1000);
  });

  it('interpolates guest-mirrored NPCs smoothly instead of snapping instantly', () => {
    mockMpService.isHost = false;
    const managerSpy = vi.spyOn(Entity.prototype, 'setNetworkTarget');

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    act(() => {
      registeredCallbacks?.onNpcUpdate?.([
        { id: 77, type: 'CAR', x: 500, y: 850, z: 0, angle: 0, speed: 100, isHit: false, color: '#e74c3c' },
      ]);
    });

    // Advance past 1.8s countdown, send target update to x=600, then step one 20ms frame
    const tAfterCountdown = stepFrames(1000, 19, 100);
    act(() => {
      registeredCallbacks?.onNpcUpdate?.([
        { id: 77, type: 'CAR', x: 600, y: 850, z: 0, angle: 0, speed: 100, isHit: false, color: '#e74c3c' },
      ]);
    });
    expect(managerSpy).toHaveBeenCalledWith(600, 850, 0, 0, 100, false);

    stepFrames(tAfterCountdown, 1, 20);
    const syncedCar = managerSpy.mock.instances[0] as Entity;
    expect(syncedCar.x).toBeGreaterThan(500);
    expect(syncedCar.x).toBeLessThan(600);
  });

  it('triggers Host Rush Waves at 30s and 15s remaining and never at 0s', () => {
    const waveSpy = vi.spyOn(EntityManager.prototype, 'spawnRushWave').mockReturnValue(12);

    render(
      <GameCanvas
        multiplayerService={mockMpService as MultiplayerService}
        onGameOver={vi.fn()}
      />
    );

    // 29s elapsed -> 31s left: no wave yet
    act(() => {
      vi.advanceTimersByTime(29000);
    });
    expect(waveSpy).not.toHaveBeenCalled();

    // 30s elapsed -> 30s left: wave30 triggers
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(waveSpy).toHaveBeenCalledTimes(1);
    expect(waveSpy).toHaveBeenLastCalledWith(12, expect.anything(), expect.any(Array));

    // 45s elapsed -> 15s left: wave15 triggers
    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(waveSpy).toHaveBeenCalledTimes(2);
    expect(waveSpy).toHaveBeenLastCalledWith(14, expect.anything(), expect.any(Array));

    // 61s elapsed -> 0s left: no extra wave triggered at game end
    act(() => {
      vi.advanceTimersByTime(16000);
    });
    expect(waveSpy).toHaveBeenCalledTimes(2);
  });
});

describe('GameCanvas Part 4 - Drift, Nitro, Near-Miss & Tactile Surfaces', () => {
  let animationCallback: ((time: number) => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    animationCallback = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const stepFrames = (startTime: number, count: number, stepMs: number = 50) => {
    let t = startTime;
    act(() => {
      if (!animationCallback) return;
      animationCallback(t);
      for (let i = 0; i < count; i++) {
        t += stepMs;
        animationCallback(t);
      }
    });
    return t;
  };

  it('activates Nitro via Shift and button, surges speed, plays sound, and does not trigger 2-finger brake while steering', () => {
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(() => {});
    vi.spyOn(TileMap.prototype, 'isColliding').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'isWater').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'getTileAt').mockReturnValue('ROAD');
    const nitroSpy = vi.spyOn(soundService, 'playNitroSound');
    const { container } = render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    const canvas = container.querySelector('.game-canvas')!;
    const speedSpan = container.querySelector('.speed .tach-row span:last-child');
    const nitroBtn = screen.getByRole('button', { name: 'Nitro' });

    // Finish 1.8s countdown and accelerate to cruising speed
    let t = stepFrames(1000, 20, 100);
    t = stepFrames(t, 20, 100);
    const cruiseKmh = parseInt(speedSpan?.textContent || '0', 10);
    expect(cruiseKmh).toBeGreaterThanOrEqual(90);

    // Hold Shift -> activates Nitro surge and plays sound
    fireEvent.keyDown(window, { code: 'ShiftLeft', key: 'Shift' });
    t = stepFrames(t, 6, 100);
    const nitroKmh = parseInt(speedSpan?.textContent || '0', 10);
    expect(nitroSpy).toHaveBeenCalledTimes(1);
    expect(nitroKmh).toBeGreaterThan(cruiseKmh + 15);
    expect(screen.getByTestId('nitro-bar-fill').classList.contains('is-active')).toBe(true);

    // Release Shift
    fireEvent.keyUp(window, { code: 'ShiftLeft', key: 'Shift' });
    t = stepFrames(t, 2, 100);

    // Simulate multi-touch: 1 finger steering on canvas + 1 finger tapping Nitro button (must NOT brake!)
    fireEvent.touchStart(canvas, {
      touches: [{ clientX: 800, clientY: 300, target: canvas }],
    });
    fireEvent.touchStart(nitroBtn, {
      touches: [
        { clientX: 800, clientY: 300, target: canvas },
        { clientX: 500, clientY: 700, target: nitroBtn },
      ],
    });
    stepFrames(t, 4, 100);
    expect(nitroSpy).toHaveBeenCalledTimes(2);
    expect(parseInt(speedSpan?.textContent || '0', 10)).toBeGreaterThan(cruiseKmh);
  });

  it('supports Arcade Drift via Space + steer and DRIFT button, recharging Nitro and firing release boost', () => {
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(() => {});
    vi.spyOn(TileMap.prototype, 'isColliding').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'isWater').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'getTileAt').mockReturnValue('ROAD');
    const driftBoostSpy = vi.spyOn(soundService, 'playDriftBoostSound');
    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    const nitroBar = screen.getByTestId('nitro-bar-fill');
    const driftBtn = screen.getByRole('button', { name: 'Drift' });

    // Finish countdown & build speed > 140
    let t = stepFrames(1000, 20, 100);
    t = stepFrames(t, 12, 100);
    const nitroBefore = parseFloat(nitroBar.style.width || '0');

    // Drift right with Space + D for 0.6s -> charges Tier 1 boost and increases Nitro
    fireEvent.keyDown(window, { code: 'KeyD', key: 'd' });
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    t = stepFrames(t, 7, 100);
    expect(driftBtn.classList.contains('is-drifting')).toBe(true);
    const nitroDuring = parseFloat(nitroBar.style.width || '0');
    expect(nitroDuring).toBeGreaterThan(nitroBefore);

    // Release Space -> triggers Tier 1 boost sound
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    fireEvent.keyUp(window, { code: 'KeyD', key: 'd' });
    t = stepFrames(t, 2, 100);
    expect(driftBoostSpy).toHaveBeenCalledTimes(1);
    expect(driftBoostSpy).toHaveBeenLastCalledWith(1);

    // Drift via on-screen DRIFT button mouseDown/Up
    fireEvent.keyDown(window, { code: 'KeyA', key: 'a' });
    fireEvent.mouseDown(driftBtn);
    t = stepFrames(t, 7, 100);
    fireEvent.mouseUp(driftBtn);
    fireEvent.keyUp(window, { code: 'KeyA', key: 'a' });
    stepFrames(t, 2, 100);
    expect(driftBoostSpy).toHaveBeenCalledTimes(2);
  });

  it('awards +2 near-miss bonus once when skimming past a car at speed, recharges Nitro, and extends combo', () => {
    const nearMissSpy = vi.spyOn(soundService, 'playNearMissSound');
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 768 });

    let spawned = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!spawned) {
        spawned = true;
        const person = new Entity(520, 850, 'PERSON');
        person.speed = 0;
        person.angle = 0;
        // Lateral offset +24px at tz=82 puts the car safely beside the bumper inside the near-miss zone
        const car = new Entity(610, 874, 'CAR');
        car.speed = 0;
        car.angle = 0;
        this.entities.push(person, car);
      }
    });

    try {
      render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
      const nitroBar = screen.getByTestId('nitro-bar-fill');

      // Step past countdown and drive past both targets at ~33 FPS (30ms ticks)
      const t = stepFrames(1000, 20, 100);
      stepFrames(t, 45, 30);

      expect(nearMissSpy).toHaveBeenCalledTimes(1);
      // +1 (PERSON) + +2 (NEAR-MISS) = 3
      expect(screen.getByText('SCORE: 3')).toBeInTheDocument();
      expect(parseFloat(nitroBar.style.width || '0')).toBeGreaterThan(60);
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: origH });
    }
  });

  it('slows car on off-road tactile surfaces, displays surface chip, and cuts through drag with Nitro', () => {
    const getTileSpy = vi.spyOn(TileMap.prototype, 'getTileAt').mockReturnValue('GRASS');
    const { container } = render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    const speedSpan = container.querySelector('.speed .tach-row span:last-child');
    const surfaceChip = screen.getByTestId('surface-chip');

    // Finish countdown & drive on GRASS
    let t = stepFrames(1000, 20, 100);
    t = stepFrames(t, 25, 100);

    expect(surfaceChip.textContent).toBe('🌿 GRAMA');
    expect(surfaceChip.style.display).toBe('inline-block');
    const grassKmh = parseInt(speedSpan?.textContent || '0', 10);
    expect(grassKmh).toBeGreaterThan(0);
    expect(grassKmh).toBeLessThanOrEqual(78);

    // Nitro ignores GRASS drag penalty
    fireEvent.keyDown(window, { code: 'ShiftLeft', key: 'Shift' });
    t = stepFrames(t, 8, 100);
    const nitroGrassKmh = parseInt(speedSpan?.textContent || '0', 10);
    expect(nitroGrassKmh).toBeGreaterThan(grassKmh + 20);
    fireEvent.keyUp(window, { code: 'ShiftLeft', key: 'Shift' });

    // Switching back to ROAD hides the surface chip
    getTileSpy.mockReturnValue('ROAD');
    stepFrames(t, 2, 100);
    expect(surfaceChip.style.display).toBe('none');
  });
});

describe('GameCanvas Part 5 - Particle Pool, Hitstop, Directional Shake & Lookahead Audio', () => {
  let animationCallback: ((time: number) => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    animationCallback = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const stepFrames = (startTime: number, count: number, stepMs: number = 25) => {
    let t = startTime;
    act(() => {
      if (!animationCallback) return;
      animationCallback(t);
      for (let i = 0; i < count; i++) {
        t += stepMs;
        animationCallback(t);
      }
    });
    return t;
  };

  it('triggers hitstop freeze-frame, directional shake, pooled particles, and dynamic BPM intensity on CAR impact', () => {
    const intensitySpy = vi.spyOn(soundService, 'setMusicIntensity');
    const playHitSpy = vi.spyOn(soundService, 'playHitSound');
    vi.spyOn(TileMap.prototype, 'isColliding').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'isWater').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'getTileAt').mockReturnValue('ROAD');

    let spawned = false;
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!spawned) {
        spawned = true;
        const car = new Entity(535, 850, 'CAR');
        car.speed = 0;
        car.angle = 0;
        this.entities.push(car);
      }
    });

    const getContextMock = HTMLCanvasElement.prototype.getContext as unknown as ReturnType<typeof vi.fn>;
    const origImpl = getContextMock.getMockImplementation()!;
    let translateCalledWithOffset = false;
    let arcDrawn = false;
    const wrapped = new WeakSet<object>();

    getContextMock.mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      const ctx = origImpl.apply(this, args) as CanvasRenderingContext2D | null;
      if (ctx && !wrapped.has(ctx)) {
        wrapped.add(ctx);
        const origTranslate = ctx.translate.bind(ctx);
        ctx.translate = ((x: number, y: number) => {
          if (Math.abs(x) > 0.1) translateCalledWithOffset = true;
          return origTranslate(x, y);
        }) as typeof ctx.translate;
        const origArc = ctx.arc.bind(ctx);
        ctx.arc = ((x: number, y: number, r: number, sa: number, ea: number, ccw?: boolean) => {
          if (r > 12) arcDrawn = true;
          return origArc(x, y, r, sa, ea, ccw);
        }) as typeof ctx.arc;
      }
      return ctx;
    });

    try {
      const { container } = render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
      const speedSpan = container.querySelector('.speed .tach-row span:last-child');

      // Advance past countdown (1.9s) and drive into the CAR at 25ms ticks (40 FPS)
      let t = stepFrames(1000, 20, 100);
      t = stepFrames(t, 45, 25);

      expect(playHitSpy).toHaveBeenCalledWith('CAR');
      expect(intensitySpy).toHaveBeenCalled();
      expect(translateCalledWithOffset).toBe(true);
      expect(arcDrawn).toBe(true);

      // Immediately after impact, hitstop keeps stepping smoothly without crashing
      const kmhAtHit = parseInt(speedSpan?.textContent || '0', 10);
      stepFrames(t, 3, 25);
      expect(parseInt(speedSpan?.textContent || '0', 10)).toBeGreaterThanOrEqual(0);
      expect(kmhAtHit).toBeGreaterThanOrEqual(0);
    } finally {
      getContextMock.mockImplementation(origImpl);
    }
  });
});

describe('GameCanvas Part 6 - 3-Act Pacing, Golden VIP, Reactive AI & Swept Collision', () => {
  let animationCallback: ((time: number) => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    animationCallback = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      animationCallback = cb;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    soundService.setMuted(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const stepFrames = (startTime: number, count: number, stepMs: number = 100) => {
    let t = startTime;
    act(() => {
      if (!animationCallback) return;
      animationCallback(t);
      for (let i = 0; i < count; i++) {
        t += stepMs;
        animationCallback(t);
      }
    });
    return t;
  };

  it('transitions through Acts 1 -> 2 -> 3 and spawns Golden VIPs in Solo mode', () => {
    const actSpy = vi.spyOn(EntityManager.prototype, 'setMatchTimeLeft');
    const vipSpy = vi.spyOn(EntityManager.prototype, 'spawnGoldenVip');
    const recordSpy = vi.spyOn(soundService, 'playNewRecordSound');

    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    // Finish 1.8s countdown so solo timer ticks
    stepFrames(1000, 20, 100);

    // Advance 22s -> timeLeft = 38 (Act 2 + Act 2 Golden VIP)
    act(() => {
      vi.advanceTimersByTime(22000);
    });
    expect(actSpy).toHaveBeenCalledWith(38);
    expect(vipSpy).toHaveBeenCalledTimes(1);
    expect(recordSpy).toHaveBeenCalled();

    // Advance another 24s -> timeLeft = 14 (Act 3 + Act 3 Golden VIP)
    act(() => {
      vi.advanceTimersByTime(24000);
    });
    expect(actSpy).toHaveBeenCalledWith(14);
    expect(vipSpy).toHaveBeenCalledTimes(2);
  });

  it('awards +15 PTS and +40 Nitro when hitting a Golden VIP motorcycle', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    let spawned = false;
    vi.spyOn(TileMap.prototype, 'isColliding').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'isWater').mockReturnValue(false);
    vi.spyOn(TileMap.prototype, 'getTileAt').mockReturnValue('ROAD');
    vi.spyOn(EntityManager.prototype, 'spawnEntity').mockImplementation(function (this: EntityManager) {
      if (!spawned) {
        spawned = true;
        const vip = new Entity(535, 850, 'MOTORCYCLE');
        vip.speed = 0;
        vip.angle = 0;
        vip.makeGoldenVip();
        this.entities.push(vip);
      }
    });

    render(<GameCanvas onGameOver={vi.fn()} skipControlsOverlay />);
    const nitroBar = screen.getByTestId('nitro-bar-fill');

    const t = stepFrames(1000, 20, 100);
    // Drive long enough for the player to catch the reactive fleeing Golden VIP motorcycle
    stepFrames(t, 75, 25);

    expect(screen.getByText('SCORE: 15')).toBeInTheDocument();
    expect(parseFloat(nitroBar.style.width || '0')).toBeGreaterThanOrEqual(85);
  });
});
