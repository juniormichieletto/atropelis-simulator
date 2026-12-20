import React, { useRef, useEffect, useState } from 'react';
import './GameCanvas.css';
import { useGameLoop } from './useGameLoop';
import { PlayerCar } from './PlayerCar';
import { InputManager } from './InputManager';
import { TileMap } from './TileMap';
import { EntityManager, Entity, ENTITY_SCALE } from './Entities';
import { soundService } from '../../services/SoundService';
import { MultiplayerService, MULTIPLAYER_CAR_COLORS } from '../../services/MultiplayerService';
import { RemotePlayerManager } from './RemotePlayerManager';
import { LocalStorageService } from '../../services/LocalStorageService';
import { getPlayerSpawnPoint } from './SpawnPoints';
import {
  buildSoloRunSummary,
  createEmptySoloRunStats,
  type SoloRunStats,
  type SoloRunSummary,
} from './SoloRunStats';
import {
  COMBO_WINDOW_SEC,
  calculateComboScore,
  getComboTier,
  getRadarEntityStyle,
  type ComboMultiplier,
} from './ComboSystem';
import {
  TAKEDOWN_PAIR_COOLDOWN_SEC,
  TAKEDOWN_VICTIM_INVULN_SEC,
  evaluateTakedown,
  getLeaderPlayerId,
} from './MultiplayerTakedown';
import {
  NEAR_MISS_NITRO_REWARD,
  NEAR_MISS_POINTS,
  NITRO_MAX,
  NITRO_MIN_TO_ACTIVATE,
  TURBO_START_NITRO_BONUS,
  getHitNitroReward,
  getSurfaceProfile,
  isNearMiss,
} from './DrivingMechanics';
import { ParticlePool } from './ParticlePool';
import {
  ScreenShakeState,
  getHitstopDuration,
  getImpactShakeConfig,
} from './GameJuice';
import {
  GOLDEN_VIP_NITRO_REWARD,
  computeFavorHitPadding,
  didSweepCrossBumper,
  getMatchAct,
} from './PacingSystem';

const COUNTDOWN_STEP_SEC = 0.6;
const COUNTDOWN_TOTAL_SEC = COUNTDOWN_STEP_SEC * 3;
const GO_BANNER_SEC = 0.65;

type CountdownStep = 3 | 2 | 1 | 'GO' | null;

interface GameCanvasProps {
  onGameOver: (score: number) => void;
  multiplayerService?: MultiplayerService;
  onBackToMenu?: () => void;
  onRematch?: () => void;
  skipControlsOverlay?: boolean;
}

interface ScorePopup {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  life: number;
}

export interface MpLeaderboardRacer {
  id: string;
  name: string;
  score: number;
  color: string;
  isLocal: boolean;
  isDisconnected?: boolean;
}

interface ElementWithFullscreen extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void>;
}

export const GameCanvas: React.FC<GameCanvasProps> = ({
  onGameOver,
  multiplayerService,
  onBackToMenu,
  onRematch,
  skipControlsOverlay = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dimensions, setDimensions] = useState({
    width: Math.round(window.visualViewport?.width || window.innerWidth),
    height: Math.round(window.visualViewport?.height || window.innerHeight),
  });
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60); // 1 minute in seconds
  const startsWithControls = Boolean(!multiplayerService && !skipControlsOverlay);
  const [showControls, setShowControls] = useState(startsWithControls);
  const [countdownStep, setCountdownStep] = useState<CountdownStep>(startsWithControls ? null : 3);
  const [isPaused, setIsPaused] = useState(() => (multiplayerService ? false : document.hidden));
  const [isManualPaused, setIsManualPaused] = useState(false);
  const [peerCount, setPeerCount] = useState(() => (multiplayerService ? multiplayerService.getConnectedPeers().length : 1));
  const pingBadgeRef = useRef<HTMLSpanElement>(null);
  const [mpFinalResults, setMpFinalResults] = useState<{ rank: number; racers: MpLeaderboardRacer[] } | null>(null);
  const mpFinalResultsRef = useRef<{ rank: number; racers: MpLeaderboardRacer[] } | null>(null);
  const [soloFinalResults, setSoloFinalResults] = useState<SoloRunSummary | null>(null);
  const soloFinalResultsRef = useRef<SoloRunSummary | null>(null);
  const initialBestScoreRef = useRef<number | null>(
    multiplayerService ? null : LocalStorageService.getBestSoloScore()
  );
  const recordBrokenRef = useRef(false);
  const [recordBroken, setRecordBroken] = useState(false);
  const runStatsRef = useRef<SoloRunStats>(createEmptySoloRunStats());
  const [comboState, setComboState] = useState<{
    hits: number;
    multiplier: ComboMultiplier;
    isOverdrive: boolean;
  }>({ hits: 0, multiplier: 1, isOverdrive: false });
  const comboBarFillRef = useRef<HTMLDivElement>(null);
  const radarPulseRef = useRef(0);
  const [liveMpScores, setLiveMpScores] = useState<MpLeaderboardRacer[]>([]);
  const [showRotatePrompt, setShowRotatePrompt] = useState(false);
  const [isMuted, setIsMuted] = useState(() => soundService.isMuted());

  const handleToggleMute = () => {
    const nextMuted = soundService.toggleMute();
    setIsMuted(nextMuted);
    if (!nextMuted) {
      soundService.playUiSound();
    }
  };

  const handleToggleOrientation = async () => {
    soundService.playUiSound();
    try {
      if (!document.fullscreenElement) {
        const root = document.documentElement as ElementWithFullscreen;
        if (root.requestFullscreen) {
          await root.requestFullscreen();
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        }
      }
      if ('orientation' in screen && screen.orientation && 'lock' in screen.orientation) {
        await screen.orientation.lock('landscape').catch(() => {});
      }
    } catch {
      // Ignored if unsupported
    }
    if (window.innerHeight > window.innerWidth) {
      setShowRotatePrompt(prev => !prev);
    }
  };

  const initialSpawn = multiplayerService
    ? getPlayerSpawnPoint(multiplayerService.getMySpawnIndex(), multiplayerService.getSpawnSeed())
    : { x: 450, y: 850, angle: 0 };
  const playerRef = useRef<PlayerCar>(new PlayerCar(initialSpawn.x, initialSpawn.y, initialSpawn.angle));
  const inputRef = useRef<InputManager | null>(null);
  const tileMapRef = useRef<TileMap>(new TileMap());
  const entityManagerRef = useRef<EntityManager>(new EntityManager());
  const remotePlayerManagerRef = useRef<RemotePlayerManager>(new RemotePlayerManager());
  const scoreRef = useRef(score);
  const showControlsRef = useRef(showControls);
  const onGameOverRef = useRef(onGameOver);
  const onRematchRef = useRef(onRematch);
  const isPausedRef = useRef(Boolean(!multiplayerService && document.hidden));
  const pauseReasonRef = useRef<'MANUAL' | 'AUTO' | null>(
    !multiplayerService && document.hidden ? 'AUTO' : null
  );
  const countdownRemainingRef = useRef(startsWithControls ? 0 : COUNTDOWN_TOTAL_SEC);
  const goBannerRemainingRef = useRef(0);
  const lastCountdownDigitRef = useRef(startsWithControls ? 0 : 3);
  const hasPlayedInitialCountdownRef = useRef(false);
  const speedTextRef = useRef<HTMLSpanElement>(null);
  const gearTextRef = useRef<HTMLSpanElement>(null);
  const rpmFillRef = useRef<HTMLDivElement>(null);
  const nitroFillRef = useRef<HTMLDivElement>(null);
  const nitroLabelRef = useRef<HTMLSpanElement>(null);
  const surfaceBadgeRef = useRef<HTMLSpanElement>(null);
  const nitroBtnRef = useRef<HTMLButtonElement>(null);
  const driftBtnRef = useRef<HTMLButtonElement>(null);
  const nearMissedIdsRef = useRef<Set<number>>(new Set());

  const isPointerDownRef = useRef(false);
  const shakeStateRef = useRef<ScreenShakeState>(new ScreenShakeState());
  const hitstopTimerRef = useRef(0);
  const particlePoolRef = useRef<ParticlePool>(new ParticlePool());
  const sprayEmitTimerRef = useRef(0);
  const popupsRef = useRef<ScorePopup[]>([]);
  const nextPopupIdRef = useRef(1);
  const lastNetworkSendRef = useRef(0);
  const lastNpcSendRef = useRef(0);
  const playerHitCooldownRef = useRef(multiplayerService ? 2.5 : 0);
  const peerHitCooldownsRef = useRef<Map<string, number>>(new Map());
  const localInvulnTimerRef = useRef(0);
  const rushWavesTriggeredRef = useRef({ wave30: false, wave15: false });
  const lowPopWaveCooldownRef = useRef(0);
  const timeLeftRef = useRef(60);
  const comboCountRef = useRef(0);
  const comboTimerRef = useRef(0);
  const prevEntityScreenYRef = useRef<Map<number, number>>(new Map());
  const lastActIdRef = useRef<1 | 2 | 3>(1);
  const goldenVipSpawnedRef = useRef({ act2: false, act3: false });

  const refreshMpLeaderboard = () => {
    if (!multiplayerService) return;
    const localRacer: MpLeaderboardRacer = {
      id: multiplayerService.myId,
      name: multiplayerService.myName,
      score: scoreRef.current,
      color: multiplayerService.myColor,
      isLocal: true,
      isDisconnected: false,
    };
    const remotes: MpLeaderboardRacer[] = Array.from(
      remotePlayerManagerRef.current.players.values()
    ).map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      color: p.color,
      isLocal: false,
      isDisconnected: p.isDisconnected,
    }));
    const sorted = [localRacer, ...remotes].sort((a, b) => b.score - a.score);
    setLiveMpScores(sorted);
  };

  // Keep refs in sync
  useEffect(() => {
    scoreRef.current = score;
    if (multiplayerService) {
      refreshMpLeaderboard();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score, multiplayerService]);

  useEffect(() => { showControlsRef.current = showControls; }, [showControls]);
  useEffect(() => { onGameOverRef.current = onGameOver; }, [onGameOver]);
  useEffect(() => { onRematchRef.current = onRematch; }, [onRematch]);

  const startLaunchCountdown = () => {
    countdownRemainingRef.current = COUNTDOWN_TOTAL_SEC;
    goBannerRemainingRef.current = 0;
    lastCountdownDigitRef.current = 3;
    setCountdownStep(3);
    soundService.playCountdownBeep(false);
  };

  const dismissControlsOverlay = () => {
    if (!showControlsRef.current) return;
    showControlsRef.current = false;
    setShowControls(false);
    startLaunchCountdown();
  };

  const pauseGame = (reason: 'MANUAL' | 'AUTO' = 'AUTO') => {
    // In multiplayer mode, NEVER pause! "no modo multiplayer não deveria ter pausa. Acaba o tempo, acabou."
    if (multiplayerService || soloFinalResultsRef.current || mpFinalResultsRef.current) return;
    if (isPausedRef.current) {
      if (reason === 'MANUAL' && pauseReasonRef.current !== 'MANUAL') {
        pauseReasonRef.current = 'MANUAL';
        setIsManualPaused(true);
      }
      return;
    }
    isPausedRef.current = true;
    pauseReasonRef.current = reason;
    setIsPaused(true);
    if (reason === 'MANUAL') {
      setIsManualPaused(true);
    }
    isPointerDownRef.current = false;
    playerRef.current.clearTarget();
    inputRef.current?.reset();
    soundService.pauseBackgroundMusic();
  };

  const resumeGame = (forceManual: boolean = false) => {
    if (mpFinalResultsRef.current || soloFinalResultsRef.current || multiplayerService) return;
    if (document.hidden || !isPausedRef.current) return;
    if (pauseReasonRef.current === 'MANUAL' && !forceManual) return;
    isPausedRef.current = false;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setIsManualPaused(false);
    soundService.resumeBackgroundMusic();
  };

  const pauseGameRef = useRef(pauseGame);
  const resumeGameRef = useRef(resumeGame);
  const dismissControlsOverlayRef = useRef(dismissControlsOverlay);
  useEffect(() => {
    pauseGameRef.current = pauseGame;
    resumeGameRef.current = resumeGame;
    dismissControlsOverlayRef.current = dismissControlsOverlay;
  });

  const resetComboState = () => {
    comboCountRef.current = 0;
    comboTimerRef.current = 0;
    setComboState({ hits: 0, multiplier: 1, isOverdrive: false });
  };

  const finalizeSoloRace = () => {
    if (multiplayerService || soloFinalResultsRef.current) return;

    const summary = buildSoloRunSummary(
      scoreRef.current,
      initialBestScoreRef.current,
      { ...runStatsRef.current }
    );
    LocalStorageService.saveScore(summary.score);
    soloFinalResultsRef.current = summary;
    setSoloFinalResults(summary);
    resetComboState();

    // 1. Freeze player car, clear target, reset inputs & juice
    playerRef.current.speed = 0;
    playerRef.current.cancelDrift();
    playerRef.current.isNitroActive = false;
    playerRef.current.clearTarget();
    inputRef.current?.reset();
    hitstopTimerRef.current = 0;
    shakeStateRef.current.reset();
    particlePoolRef.current.clear();

    // 2. Pause game loop
    isPausedRef.current = true;
    pauseReasonRef.current = null;
    setIsPaused(true);
    setIsManualPaused(false);

    // 3. Stop background music & engine audio nodes
    soundService.stopBackgroundMusic();
  };

  const handleSoloPlayAgain = () => {
    soundService.playUiSound();
    soundService.stopBackgroundMusic();
    onRematchRef.current?.();
  };

  const finalizeMultiplayerRace = () => {
    if (!multiplayerService || mpFinalResultsRef.current) return;

    const localRacer: MpLeaderboardRacer = {
      id: multiplayerService.myId,
      name: multiplayerService.myName,
      score: scoreRef.current,
      color: multiplayerService.myColor,
      isLocal: true,
      isDisconnected: false,
    };
    const remotes: MpLeaderboardRacer[] = Array.from(
      remotePlayerManagerRef.current.players.values()
    ).map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      color: p.color,
      isLocal: false,
      isDisconnected: p.isDisconnected,
    }));
    const sorted = [localRacer, ...remotes].sort((a, b) => b.score - a.score);
    const myRank = sorted.findIndex((p) => p.isLocal) + 1;

    LocalStorageService.saveMultiplayerScore(scoreRef.current, myRank, sorted.length);
    const finalResults = { rank: myRank, racers: sorted };
    mpFinalResultsRef.current = finalResults;
    setMpFinalResults(finalResults);
    resetComboState();

    // 1. Freeze player car, clear target, reset inputs & juice
    playerRef.current.speed = 0;
    playerRef.current.cancelDrift();
    playerRef.current.isNitroActive = false;
    playerRef.current.clearTarget();
    inputRef.current?.reset();
    hitstopTimerRef.current = 0;
    shakeStateRef.current.reset();
    particlePoolRef.current.clear();

    // 2. Pause game loop
    isPausedRef.current = true;
    setIsPaused(true);

    // 3. Stop background music & engine audio nodes
    soundService.stopBackgroundMusic();
  };

  // Configure multiplayer callbacks and custom car palette if in multiplayer mode
  useEffect(() => {
    if (!multiplayerService) return;

    // In multiplayer mode: obstacles NEVER respawn; population strictly decreases on collisions
    entityManagerRef.current.allowRespawn = false;
    if (multiplayerService.isHost) {
      entityManagerRef.current.initMultiplayer(40, tileMapRef.current);
    } else {
      entityManagerRef.current.entities = [];
    }

    // Apply player's unique randomized spawn point and start grace period
    const spawn = getPlayerSpawnPoint(
      multiplayerService.getMySpawnIndex(),
      multiplayerService.getSpawnSeed()
    );
    playerRef.current.x = spawn.x;
    playerRef.current.y = spawn.y;
    playerRef.current.angle = spawn.angle;
    playerHitCooldownRef.current = 2.5;

    // Apply player's unique auto-selected car palette
    const playerColor = multiplayerService.getMyColor();
    const matched = MULTIPLAYER_CAR_COLORS.find(
      c => c.main.toLowerCase() === playerColor.toLowerCase()
    );
    if (matched) {
      playerRef.current.color = matched.main;
      playerRef.current.colorDark = matched.dark;
      playerRef.current.accentColor = matched.accent;
    }

    multiplayerService.setCallbacks({
      onPeersUpdated: (peers) => {
        setPeerCount(peers.length);
        refreshMpLeaderboard();
      },
      onPeerLeave: (peerId) => {
        remotePlayerManagerRef.current.markDisconnected(peerId);
        refreshMpLeaderboard();
      },
      onGameStarted: () => {
        finalizeMultiplayerRace();
        onRematchRef.current?.();
      },
      onRemotePlayerUpdate: (data) => {
        const prev = remotePlayerManagerRef.current.players.get(data.id);
        const shouldRefresh = !prev || prev.isDisconnected || prev.score !== data.score;
        remotePlayerManagerRef.current.updateFromNetwork(data);
        if (shouldRefresh) {
          refreshMpLeaderboard();
        }
      },
      onNpcUpdate: (npcList) => {
        if (!multiplayerService.isHost) {
          const em = entityManagerRef.current;
          const remoteIds = new Set(npcList.map((n) => n.id));

          npcList.forEach((n) => {
            let local = em.entities.find((e) => e.id === n.id);
            if (!local) {
              local = new Entity(n.x, n.y, n.type);
              local.id = n.id;
              local.setCarColor(n.color);
              local.x = n.x;
              local.y = n.y;
              local.z = n.z;
              local.angle = n.angle;
              em.entities.push(local);
            }
            local.setNetworkTarget(n.x, n.y, n.z, n.angle, n.speed, n.isHit);
          });

          // In multiplayer, clean up entities that the host already despawned/destroyed
          em.entities = em.entities.filter((e) => remoteIds.has(e.id) || e.isHit);
        }
      },
      onPlayerHit: (hitterId, targetId) => {
        const isTargetMe = targetId ? targetId === multiplayerService.myId : hitterId !== multiplayerService.myId;
        if (isTargetMe && hitterId !== multiplayerService.myId && !mpFinalResultsRef.current) {
          soundService.playHitSound('CAR');
          shakeStateRef.current.trigger(getImpactShakeConfig('TAKEDOWN', 1.0, 0, 1));
          hitstopTimerRef.current = Math.max(hitstopTimerRef.current, getHitstopDuration('TAKEDOWN'));
          playerRef.current.speed *= 0.65;
          localInvulnTimerRef.current = TAKEDOWN_VICTIM_INVULN_SEC;
          const canvas = canvasRef.current;
          const W = canvas ? canvas.width : window.innerWidth;
          const H = canvas ? canvas.height : window.innerHeight;
          particlePoolRef.current.spawnBurst({
            x: W * 0.5,
            y: H - 105,
            count: 16,
            color: '#ff2a85',
            secondaryColor: '#ffbe0b',
            kind: 'spark',
            speedMin: 110,
            speedMax: 280,
          });
          particlePoolRef.current.spawnRing(W * 0.5, H - 105, '#ff2a85', 68, 0.3);
          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: 'ATINGIDO!',
            color: '#ff2a85',
            x: W * 0.5,
            y: H - 140,
            life: 1.0,
          });
        }
      },
      onNpcHit: (npcId, hitterId, hitParams) => {
        if (hitterId !== multiplayerService.myId) {
          const target = entityManagerRef.current.entities.find((e) => e.id === npcId);
          if (target && !target.isHit) {
            target.triggerHit(
              hitParams?.x ?? target.x,
              hitParams?.y ?? target.y,
              hitParams?.angle ?? 0,
              hitParams?.speed ?? 120
            );
            soundService.playHitSound(target.type);
          }
        }
      },
    });

    refreshMpLeaderboard();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiplayerService]);

  const getAllMpPlayerCoords = () => {
    const coords = [{ x: playerRef.current.x, y: playerRef.current.y }];
    for (const p of remotePlayerManagerRef.current.players.values()) {
      if (!p.isDisconnected) {
        coords.push({ x: p.x, y: p.y });
      }
    }
    return coords;
  };

  const getCurrentMpLeaderId = (): string | null => {
    if (!multiplayerService) return null;
    const racers = [
      { id: multiplayerService.myId, score: scoreRef.current, isDisconnected: false },
      ...Array.from(remotePlayerManagerRef.current.players.values()).map((p) => ({
        id: p.id,
        score: p.score,
        isDisconnected: p.isDisconnected,
      })),
    ];
    return getLeaderPlayerId(racers);
  };

  useEffect(() => {
    timeLeftRef.current = timeLeft;

    if (timeLeft <= 0) {
      if (multiplayerService) {
        finalizeMultiplayerRace();
      } else {
        finalizeSoloRace();
      }
      return;
    }

    if (!multiplayerService && !soloFinalResultsRef.current) {
      const act = getMatchAct(timeLeft);
      entityManagerRef.current.setMatchTimeLeft(timeLeft);
      const canvas = canvasRef.current;
      const W = canvas ? canvas.width : window.innerWidth;
      const H = canvas ? canvas.height : window.innerHeight;

      if (act.id !== lastActIdRef.current) {
        lastActIdRef.current = act.id;
        popupsRef.current.push({
          id: nextPopupIdRef.current++,
          text: act.bannerText,
          color: act.bannerColor,
          x: W * 0.5,
          y: Math.floor(H * 0.3),
          life: 1.5,
        });
      }

      if (timeLeft <= 38 && !goldenVipSpawnedRef.current.act2) {
        goldenVipSpawnedRef.current.act2 = true;
        const vip = entityManagerRef.current.spawnGoldenVip(
          playerRef.current.x,
          playerRef.current.y,
          tileMapRef.current,
          playerRef.current.angle
        );
        if (vip) {
          soundService.playNewRecordSound();
          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: '★ VIP DOURADO! (+15)',
            color: '#ffbe0b',
            x: W * 0.5,
            y: Math.floor(H * 0.36),
            life: 1.5,
          });
        }
      }

      if (timeLeft <= 14 && !goldenVipSpawnedRef.current.act3) {
        goldenVipSpawnedRef.current.act3 = true;
        const vip = entityManagerRef.current.spawnGoldenVip(
          playerRef.current.x,
          playerRef.current.y,
          tileMapRef.current,
          playerRef.current.angle
        );
        if (vip) {
          soundService.playNewRecordSound();
          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: '★ VIP DOURADO! (+15)',
            color: '#ffbe0b',
            x: W * 0.5,
            y: Math.floor(H * 0.36),
            life: 1.5,
          });
        }
      }
    }

    if (multiplayerService?.isHost && !mpFinalResultsRef.current) {
      const canvas = canvasRef.current;
      const W = canvas ? canvas.width : window.innerWidth;
      const H = canvas ? canvas.height : window.innerHeight;
      if (timeLeft <= 30 && !rushWavesTriggeredRef.current.wave30) {
        rushWavesTriggeredRef.current.wave30 = true;
        entityManagerRef.current.spawnRushWave(12, tileMapRef.current, getAllMpPlayerCoords());
        popupsRef.current.push({
          id: nextPopupIdRef.current++,
          text: '⚡ ONDA DE RUSH!',
          color: '#00e5ff',
          x: W * 0.5,
          y: Math.floor(H * 0.32),
          life: 1.5,
        });
      }
      if (timeLeft <= 15 && !rushWavesTriggeredRef.current.wave15) {
        rushWavesTriggeredRef.current.wave15 = true;
        entityManagerRef.current.spawnRushWave(14, tileMapRef.current, getAllMpPlayerCoords());
        popupsRef.current.push({
          id: nextPopupIdRef.current++,
          text: '🔥 ONDA FINAL!',
          color: '#ffbe0b',
          x: W * 0.5,
          y: Math.floor(H * 0.32),
          life: 1.5,
        });
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, multiplayerService]);

  const handlePlayAgain = () => {
    if (!multiplayerService || !multiplayerService.isHost) return;
    soundService.playUiSound();
    multiplayerService.startGame();
  };

  const handleInteraction = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    playerRef.current.setPointerScreenX(clientX, canvas.width);
  };

  useEffect(() => {
    if (!inputRef.current) {
      inputRef.current = new InputManager();
    }

    const handlePauseAuto = () => pauseGameRef.current('AUTO');
    const handleResumeAuto = () => resumeGameRef.current(false);

    const handleVisibilityChange = () => {
      // In multiplayer mode, NEVER pause on tab switch!
      if (multiplayerService) return;
      if (document.hidden) {
        pauseGameRef.current('AUTO');
      } else {
        resumeGameRef.current(false);
      }
    };

    const getViewportSize = () => {
      const el = containerRef.current;
      const width =
        el && el.clientWidth > 0
          ? el.clientWidth
          : Math.round(window.visualViewport?.width || window.innerWidth);
      const height =
        el && el.clientHeight > 0
          ? el.clientHeight
          : Math.round(window.visualViewport?.height || window.innerHeight);
      return { width, height };
    };

    const handleResize = () => {
      const next = getViewportSize();
      setDimensions((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next
      );
      if (next.width >= next.height) {
        setShowRotatePrompt(false);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    const handleOrientationChange = () => {
      handleResize();
      setTimeout(handleResize, 100);
      setTimeout(handleResize, 300);
      setTimeout(handleResize, 600);
    };
    window.addEventListener('orientationchange', handleOrientationChange);
    if (window.screen?.orientation) {
      window.screen.orientation.addEventListener('change', handleOrientationChange);
    }

    const handleKeyDownDismiss = (e: KeyboardEvent) => {
      if (mpFinalResultsRef.current) return;
      if (soloFinalResultsRef.current) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          soundService.playUiSound();
          soundService.stopBackgroundMusic();
          onRematchRef.current?.();
        }
        return;
      }
      if (
        !multiplayerService &&
        !showControlsRef.current &&
        (e.code === 'Escape' || e.code === 'KeyP')
      ) {
        e.preventDefault();
        soundService.playUiSound();
        if (isPausedRef.current) {
          resumeGameRef.current(true);
        } else {
          pauseGameRef.current('MANUAL');
        }
        return;
      }
      if (
        !showControlsRef.current &&
        !soloFinalResultsRef.current &&
        !mpFinalResultsRef.current &&
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      resumeGameRef.current(false);
      if (
        showControlsRef.current &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'Enter'].includes(e.code)
      ) {
        dismissControlsOverlayRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDownDismiss);

    const isHudTarget = (target: EventTarget | null) => {
      return target instanceof Element && Boolean(
        target.closest('.game-hud') ||
        target.closest('.driving-actions-bar') ||
        target.closest('.drive-action-btn') ||
        target.closest('.quit-btn') ||
        target.closest('.pause-btn') ||
        target.closest('.mute-btn') ||
        target.closest('.orientation-btn') ||
        target.closest('.rotate-prompt-overlay') ||
        target.closest('.pause-overlay') ||
        target.closest('.solo-results-overlay') ||
        target.closest('.mp-results-overlay')
      );
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (mpFinalResultsRef.current || soloFinalResultsRef.current) return;
      resumeGameRef.current(false);
      if (isHudTarget(e.target) || isPausedRef.current) return;
      isPointerDownRef.current = true;
      handleInteraction(e.clientX);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (mpFinalResultsRef.current || soloFinalResultsRef.current || isPausedRef.current) return;
      if (isPointerDownRef.current) {
        handleInteraction(e.clientX);
      }
    };

    const handleMouseUp = () => {
      isPointerDownRef.current = false;
      playerRef.current.clearTarget();
    };

    const getCanvasTouches = (touches: TouchList) => {
      return Array.from(touches).filter((touch) => !isHudTarget(touch.target));
    };

    const syncTouchBrake = (canvasTouches: Touch[]) => {
      const isTwoFingerBrake = canvasTouches.length >= 2;
      inputRef.current?.setManualInput({
        forward: false,
        backward: isTwoFingerBrake,
        left: false,
        right: false,
      });
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (mpFinalResultsRef.current || soloFinalResultsRef.current) return;
      resumeGameRef.current(false);
      if (isHudTarget(e.target) || isPausedRef.current) return;
      const canvasTouches = getCanvasTouches(e.touches);
      isPointerDownRef.current = canvasTouches.length > 0;
      syncTouchBrake(canvasTouches);
      if (canvasTouches[0]) {
        handleInteraction(canvasTouches[0].clientX);
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (mpFinalResultsRef.current || soloFinalResultsRef.current || isPausedRef.current) return;
      const canvasTouches = getCanvasTouches(e.touches);
      syncTouchBrake(canvasTouches);
      if (isPointerDownRef.current && canvasTouches[0]) {
        handleInteraction(canvasTouches[0].clientX);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      const canvasTouches = getCanvasTouches(e.touches);
      syncTouchBrake(canvasTouches);
      if (canvasTouches.length === 0) {
        isPointerDownRef.current = false;
        playerRef.current.clearTarget();
      } else if (canvasTouches[0]) {
        handleInteraction(canvasTouches[0].clientX);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handlePauseAuto);
    window.addEventListener('focus', handleResumeAuto);
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchstart', handleTouchStart);
    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleTouchEnd);

    soundService.startBackgroundMusic();
    if (!showControlsRef.current && !hasPlayedInitialCountdownRef.current) {
      hasPlayedInitialCountdownRef.current = true;
      soundService.playCountdownBeep(false);
    }

    const startTime = Date.now();
    const timer = setInterval(() => {
      if (multiplayerService) {
        // Wall-clock calculation: immune to background tab throttling!
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        const remaining = Math.max(0, 60 - elapsed);
        setTimeLeft(remaining);
        if (remaining <= 0) {
          clearInterval(timer);
        }
      } else {
        if (
          isPausedRef.current ||
          showControlsRef.current ||
          countdownRemainingRef.current > 0 ||
          soloFinalResultsRef.current
        ) {
          return;
        }
        setTimeLeft(prev => {
          if (prev <= 1) {
            clearInterval(timer);
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    let pingInterval: ReturnType<typeof setInterval> | null = null;
    if (multiplayerService) {
      const updatePing = async () => {
        const ms = await multiplayerService.getPing();
        if (pingBadgeRef.current) {
          const quality = ms === null ? '' : ms < 80 ? 'good' : ms < 160 ? 'medium' : 'poor';
          pingBadgeRef.current.className = `mp-hud-ping ${quality}`.trim();
          pingBadgeRef.current.textContent = `📶 ${ms !== null ? `${ms}ms` : '--'}`;
        }
      };
      void updatePing();
      pingInterval = setInterval(updatePing, 2000);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handlePauseAuto);
      window.removeEventListener('focus', handleResumeAuto);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
      if (window.screen?.orientation) {
        window.screen.orientation.removeEventListener('change', handleOrientationChange);
      }
      window.removeEventListener('keydown', handleKeyDownDismiss);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      clearInterval(timer);
      if (pingInterval) clearInterval(pingInterval);
      soundService.stopBackgroundMusic();
      if (inputRef.current) {
        inputRef.current.destroy();
        inputRef.current = null;
      }
    };
  }, [multiplayerService]);

  /**
   * 🔒 REGRA ESTRITA DE DESIGN (CAMERA & PROJECTION FREEZE - NÃO ALTERAR):
   * Parâmetros de projeção 3D (camHeight = 52, baseCamDist = 82, focalLength,
   * carContactY e baseHorizonY) estão congelados e aprovados para manter
   * proporções idênticas em Desktop, Mobile Retrato e Mobile Horizontal.
   */
  const getCameraParams = (H: number, player: PlayerCar, tileMap: TileMap) => {
    const camAngle = player.angle - player.steerVisual * 0.1;
    const cosCam = Math.cos(camAngle);
    const sinCam = Math.sin(camAngle);
    const baseCamDist = 82;
    let camDist = baseCamDist;
    for (let testDist = 20; testDist <= baseCamDist; testDist += 12) {
      const testX = player.x - cosCam * testDist;
      const testY = player.y - sinCam * testDist;
      if (tileMap.isColliding(testX, testY, 6)) {
        camDist = Math.max(24, testDist - 12);
        break;
      }
    }
    const camX = player.x - cosCam * camDist;
    const camY = player.y - sinCam * camDist;
    const camHeight = 52;
    const isLandscapeMobile = H < 520;
    const baseHorizonY = Math.floor(H * (isLandscapeMobile ? 0.35 : 0.38));
    // Lock focalLength so that ground contact at baseCamDist projects smoothly onto the player car contact line
    const carContactY = isLandscapeMobile ? H - 64 : H - 92;
    const focalLength = Math.max(
      isLandscapeMobile ? 420 : 320,
      ((carContactY - baseHorizonY) * baseCamDist) / camHeight
    );

    return { camAngle, cosCam, sinCam, camDist, camX, camY, camHeight, baseHorizonY, focalLength, isLandscapeMobile };
  };

  const update = (dt: number) => {
    if (isPausedRef.current || mpFinalResultsRef.current || soloFinalResultsRef.current) return;
    const player = playerRef.current;
    if (!inputRef.current) return;
    const input = inputRef.current.getMovementInput();
    const tileMap = tileMapRef.current;
    const entityManager = entityManagerRef.current;

    if (showControlsRef.current) {
      player.speed = 0;
      soundService.updateEngineSound(0, 0, false);
      return;
    }

    if (hitstopTimerRef.current > 0) {
      hitstopTimerRef.current = Math.max(0, hitstopTimerRef.current - dt);
      shakeStateRef.current.update(dt);
      particlePoolRef.current.update(dt);
      radarPulseRef.current += dt;
      popupsRef.current.forEach(p => {
        p.y -= 55 * dt;
        p.life -= dt;
      });
      popupsRef.current = popupsRef.current.filter(p => p.life > 0);
      return;
    }

    if (countdownRemainingRef.current > 0) {
      player.speed = 0;
      player.isBraking = false;
      const revving = input.forward || isPointerDownRef.current;
      soundService.updateEngineSound(revving ? 230 : 30, 0, false);

      countdownRemainingRef.current = Math.max(0, countdownRemainingRef.current - dt);
      if (countdownRemainingRef.current > 0) {
        const nextDigit = Math.ceil(countdownRemainingRef.current / COUNTDOWN_STEP_SEC) as 3 | 2 | 1;
        if (nextDigit < lastCountdownDigitRef.current) {
          lastCountdownDigitRef.current = nextDigit;
          setCountdownStep(nextDigit);
          soundService.playCountdownBeep(false);
        }
        return;
      }

      lastCountdownDigitRef.current = 0;
      goBannerRemainingRef.current = GO_BANNER_SEC;
      setCountdownStep('GO');
      soundService.playCountdownBeep(true);

      const wantsTurboStart = input.forward || isPointerDownRef.current;
      if (wantsTurboStart) {
        player.speed = player.maxSpeed * 1.1;
        player.addNitro(TURBO_START_NITRO_BONUS);
        if (!multiplayerService) {
          runStatsRef.current.turboStart = true;
        }
        soundService.playTurboStartSound();
        const canvas = canvasRef.current;
        const W = canvas ? canvas.width : window.innerWidth;
        const H = canvas ? canvas.height : window.innerHeight;
        popupsRef.current.push({
          id: nextPopupIdRef.current++,
          text: 'TURBO START!',
          color: '#ffbe0b',
          x: W * 0.5,
          y: H < 520 ? H - 110 : H - 140,
          life: 1.1,
        });
      }
    } else if (goBannerRemainingRef.current > 0) {
      goBannerRemainingRef.current = Math.max(0, goBannerRemainingRef.current - dt);
      if (goBannerRemainingRef.current === 0) {
        setCountdownStep(null);
      }
    }

    const oldX = player.x;
    const oldY = player.y;

    // Resolve tactile road surface & action inputs (Drift / Nitro)
    const surface = tileMap.isWater(player.x, player.y)
      ? getSurfaceProfile('WATER')
      : getSurfaceProfile(tileMap.getTileAt(player.x, player.y));
    const actions = inputRef.current.getActionInput();

    // Auto-accelerate is active once the controls overlay is dismissed
    const driveEvents = player.update(dt, {
      ...input,
      ...actions,
      surface,
      autoAccelerate: !showControlsRef.current,
    });

    if (driveEvents.nitroStarted) {
      soundService.playNitroSound();
    }
    if (driveEvents.driftBoostReleased !== 0) {
      soundService.playDriftBoostSound(driveEvents.driftBoostReleased);
      const canvas = canvasRef.current;
      const W = canvas ? canvas.width : window.innerWidth;
      const H = canvas ? canvas.height : window.innerHeight;
      const boostColor = driveEvents.driftBoostReleased === 2 ? '#ffbe0b' : '#00e5ff';
      particlePoolRef.current.spawnBurst({
        x: W * 0.5,
        y: H < 520 ? H - 62 : H - 90,
        count: driveEvents.driftBoostReleased === 2 ? 18 : 10,
        color: boostColor,
        secondaryColor: '#ffffff',
        kind: 'spark',
        speedMin: 110,
        speedMax: 260,
        spreadAngle: Math.PI * 0.9,
        baseAngle: Math.PI * 0.5,
      });
      popupsRef.current.push({
        id: nextPopupIdRef.current++,
        text: driveEvents.driftBoostReleased === 2 ? 'SUPER DRIFT!' : 'DRIFT BOOST!',
        color: boostColor,
        x: W * 0.5,
        y: H < 520 ? H - 115 : H - 148,
        life: 0.95,
      });
    }

    // Update continuous Top Gear 3000 engine sound & 5-speed transmission pitch
    soundService.updateEngineSound(
      player.speed,
      player.steerVisual,
      player.isBraking,
      player.isNitroActive,
      player.isDrifting
    );

    // Dynamic BPM scaling (lookahead Web Audio scheduler)
    soundService.setMusicIntensity({
      speedRatio: Math.abs(player.speed) / player.maxSpeed,
      isOverdrive: comboCountRef.current >= 11,
      isFinalRush: timeLeftRef.current <= 15 && timeLeftRef.current > 0,
      isNitroActive: player.isNitroActive,
    });

    // Periodic off-road / drift particles in the zero-GC pool
    if (surface.dustColor && Math.abs(player.speed) > 70) {
      sprayEmitTimerRef.current += dt;
      if (sprayEmitTimerRef.current >= 0.08) {
        sprayEmitTimerRef.current = 0;
        const canvas = canvasRef.current;
        const W = canvas ? canvas.width : window.innerWidth;
        const H = canvas ? canvas.height : window.innerHeight;
        const baseY = H < 520 ? H - 52 : H - 78;
        particlePoolRef.current.spawnBurst({
          x: W * 0.5 + player.steerVisual * 26,
          y: baseY,
          count: 2,
          color: surface.dustColor,
          kind: 'spray',
          speedMin: 35,
          speedMax: 95,
          sizeMin: 5,
          sizeMax: 10,
          lifeMin: 0.18,
          lifeMax: 0.32,
          gravity: 110,
          spreadAngle: Math.PI * 0.8,
          baseAngle: -Math.PI / 2,
        });
      }
    }

    // Building Wall Hull Collision with tight 7px hull matching the 3D car body
    const hullRadius = 7;
    if (tileMap.isColliding(player.x, player.y, hullRadius)) {
      const collisionForce = Math.abs(player.speed);
      const canSlideX = !tileMap.isColliding(player.x, oldY, hullRadius);
      const canSlideY = !tileMap.isColliding(oldX, player.y, hullRadius);

      if (canSlideX) {
        player.y = oldY;
        player.speed *= 0.94;
        // Gently align car heading toward the horizontal street axis (0 or PI)
        const targetAxis = Math.cos(player.angle) >= 0 ? 0 : Math.PI;
        let diff = targetAxis - player.angle;
        while (diff < -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        player.angle += diff * Math.min(1, dt * 6);
      } else if (canSlideY) {
        player.x = oldX;
        player.speed *= 0.94;
        // Gently align car heading toward the vertical street axis (PI/2 or -PI/2)
        const targetAxis = Math.sin(player.angle) >= 0 ? Math.PI / 2 : -Math.PI / 2;
        let diff = targetAxis - player.angle;
        while (diff < -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        player.angle += diff * Math.min(1, dt * 6);
      } else {
        player.x = oldX;
        player.y = oldY;
        player.speed = -player.speed * 0.45; // Bounce back on head-on hit
        player.cancelDrift();
        // Nudge angle slightly so auto-accelerate doesn't trap the car in a 90-degree bounce loop
        player.angle += (player.steerVisual >= 0 ? 1 : -1) * 0.32;
      }

      if (collisionForce > 45 && !shakeStateRef.current.isActive()) {
        soundService.playHitSound('WALL');
        shakeStateRef.current.trigger(
          getImpactShakeConfig('WALL', collisionForce / player.maxSpeed, player.steerVisual >= 0 ? -1 : 1, 0.45)
        );
        hitstopTimerRef.current = Math.max(hitstopTimerRef.current, getHitstopDuration('WALL'));
        const canvas = canvasRef.current;
        const W = canvas ? canvas.width : window.innerWidth;
        const H = canvas ? canvas.height : window.innerHeight;
        particlePoolRef.current.spawnBurst({
          x: W * 0.5,
          y: H < 520 ? H - 82 : H - 108,
          count: 10,
          color: '#cbd5e1',
          secondaryColor: '#ffbe0b',
          kind: 'spark',
          speedMin: 90,
          speedMax: 240,
        });
      }
    }

    // Update screen shake, particles, radar pulse, combo decay & floating score popups
    radarPulseRef.current += dt;
    shakeStateRef.current.update(dt);
    particlePoolRef.current.update(dt);

    if (comboTimerRef.current > 0) {
      comboTimerRef.current = Math.max(0, comboTimerRef.current - dt);
      if (comboTimerRef.current === 0) {
        comboCountRef.current = 0;
        setComboState({ hits: 0, multiplier: 1, isOverdrive: false });
      }
    }

    popupsRef.current.forEach(p => {
      p.y -= 55 * dt;
      p.life -= dt;
    });
    popupsRef.current = popupsRef.current.filter(p => p.life > 0);

    // Entity Collision: project entities with the exact 3D camera matrix so hits only trigger
    // when an obstacle visually touches the player car's bumper/fenders on screen!
    const canvas = canvasRef.current;
    const W = canvas ? canvas.width : window.innerWidth;
    const H = canvas ? canvas.height : window.innerHeight;
    const { camAngle, cosCam, sinCam, camX, camY, camHeight, baseHorizonY, focalLength, isLandscapeMobile } = getCameraParams(
      H,
      player,
      tileMap
    );

    const { scale: carScale } = player.getVisualDimensions(W, H);
    const carScreenX = W * 0.5 + player.steerVisual * 26;
    const carBottomY = isLandscapeMobile ? H - 52 : H - 78;
    // Visual bumper/fender footprint of the player's car on screen
    const carHalfW = 58 * carScale;
    const carFrontY = carBottomY - (isLandscapeMobile ? 42 : 36) * carScale;
    const carRearY = carBottomY + (isLandscapeMobile ? 18 : 6) * carScale;

    entityManager.update(dt, player.x, player.y, tileMap, player.angle, player.speed);

    entityManager.entities.forEach(entity => {
      if (!entity.isAlive || entity.isHit) {
        prevEntityScreenYRef.current.delete(entity.id);
        return;
      }

      const dx = entity.x - camX;
      const dy = entity.y - camY;
      const tz = dx * cosCam + dy * sinCam;
      if (tz < 18 || tz > 260) {
        prevEntityScreenYRef.current.delete(entity.id);
        return;
      }

      const tx = -dx * sinCam + dy * cosCam;
      const entityScreenX = W * 0.5 + (tx / tz) * focalLength;
      const entityScreenY = baseHorizonY + (camHeight / tz) * focalLength;
      const prevScreenY = prevEntityScreenYRef.current.get(entity.id);
      prevEntityScreenYRef.current.set(entity.id, entityScreenY);

      const s = Math.min((focalLength / Math.max(tz, 76)) * ENTITY_SCALE, 48);
      const relAngle = entity.angle - (camAngle + Math.atan2(tx, tz) * 0.55);
      const sideAmt = Math.abs(Math.sin(relAngle));

      const entityVisualHalfW =
        entity.type === 'PERSON'
          ? 1.4 * s
          : entity.type === 'BIKE'
            ? (1.7 + sideAmt * 2.2) * s
            : entity.type === 'MOTORCYCLE'
              ? (2.4 + sideAmt * 2.5) * s
              : (5.8 + sideAmt * 1.2) * s;

      // Swept anti-tunneling + Favor-the-Player horizontal padding
      const favorPadding = computeFavorHitPadding(entity.points > 0, carScale);
      const sweptHit = didSweepCrossBumper(prevScreenY, entityScreenY, carFrontY, carRearY);
      if (
        sweptHit &&
        Math.abs(entityScreenX - carScreenX) <= carHalfW + entityVisualHalfW + favorPadding
      ) {
        prevEntityScreenYRef.current.delete(entity.id);
        // Hit! Launch entity into 3D accident flight right from the front bumper
        let totalPoints = entity.points;
        let popupText = `${entity.points > 0 ? '+' : ''}${entity.points} PTS`;
        let popupColor = '#ff2a85';
        let hadActiveCombo = false;

        if (entity.points > 0) {
          comboCountRef.current += 1;
          comboTimerRef.current = COMBO_WINDOW_SEC;
          player.addNitro(entity.isGoldenVip ? GOLDEN_VIP_NITRO_REWARD : getHitNitroReward(entity.type));
          const comboScore = calculateComboScore(entity.points, comboCountRef.current);
          const tier = getComboTier(comboCountRef.current);
          totalPoints = comboScore.totalPoints;
          popupColor = entity.isGoldenVip ? '#ffbe0b' : tier.color;
          popupText = entity.isGoldenVip
            ? `★ VIP +${totalPoints} PTS!`
            : comboScore.multiplier >= 2
              ? `+${totalPoints} PTS (${tier.label})`
              : `+${totalPoints} PTS`;
          setComboState({
            hits: comboCountRef.current,
            multiplier: comboScore.multiplier,
            isOverdrive: comboScore.isOverdrive,
          });
        } else if (entity.type === 'CAR') {
          hadActiveCombo = comboCountRef.current >= 2;
          resetComboState();
          player.addNitro(getHitNitroReward('CAR'));
          player.cancelDrift();
        }

        if (!multiplayerService) {
          if (entity.type === 'PERSON') runStatsRef.current.persons += 1;
          else if (entity.type === 'BIKE') runStatsRef.current.bikes += 1;
          else if (entity.type === 'MOTORCYCLE') runStatsRef.current.motorcycles += 1;
          else if (entity.type === 'CAR') runStatsRef.current.cars += 1;
          runStatsRef.current.maxCombo = Math.max(runStatsRef.current.maxCombo, comboCountRef.current);

          const nextScore = scoreRef.current + totalPoints;
          if (
            initialBestScoreRef.current !== null &&
            !recordBrokenRef.current &&
            nextScore > initialBestScoreRef.current
          ) {
            recordBrokenRef.current = true;
            setRecordBroken(true);
            soundService.playNewRecordSound();
            if (canvas) {
              popupsRef.current.push({
                id: nextPopupIdRef.current++,
                text: 'NOVO RECORDE!',
                color: '#ffbe0b',
                x: W * 0.5,
                y: carFrontY - 52,
                life: 1.3,
              });
            }
          }
          scoreRef.current = nextScore;
        }

        setScore(prev => prev + totalPoints);
        entity.triggerHit(player.x, player.y, player.angle, player.speed);
        if (entity.points > 0 && comboCountRef.current > 1) {
          soundService.playHitSound(entity.type, comboCountRef.current);
        } else {
          soundService.playHitSound(entity.type);
        }
        if (hadActiveCombo) {
          soundService.playComboBreakSound();
        }
        const hitSpeedRatio = Math.abs(player.speed) / player.maxSpeed;
        const impactDirX = entityScreenX >= carScreenX ? -0.7 : 0.7;
        shakeStateRef.current.trigger(
          getImpactShakeConfig(entity.type, hitSpeedRatio, impactDirX, 0.7)
        );
        hitstopTimerRef.current = Math.max(
          hitstopTimerRef.current,
          getHitstopDuration(entity.type)
        );

        if (entity.isGoldenVip) {
          particlePoolRef.current.spawnBurst({
            x: entityScreenX,
            y: carFrontY - 12,
            count: 24,
            color: '#ffbe0b',
            secondaryColor: '#ffffff',
            kind: 'confetti',
            speedMin: 110,
            speedMax: 300,
          });
          particlePoolRef.current.spawnRing(entityScreenX, carFrontY, '#ffbe0b', 76, 0.36);
        } else if (entity.type === 'CAR') {
          particlePoolRef.current.spawnBurst({
            x: entityScreenX,
            y: carFrontY,
            count: 18,
            color: '#ff2a55',
            secondaryColor: '#ffbe0b',
            kind: 'debris',
            speedMin: 110,
            speedMax: 290,
          });
          particlePoolRef.current.spawnBurst({
            x: entityScreenX,
            y: carFrontY,
            count: 7,
            color: 'rgba(180, 185, 200, 0.65)',
            kind: 'smoke',
            speedMin: 30,
            speedMax: 90,
            sizeMin: 8,
            sizeMax: 16,
            lifeMin: 0.3,
            lifeMax: 0.55,
          });
          particlePoolRef.current.spawnRing(entityScreenX, carFrontY, '#ff2a55', 74, 0.32);
        } else if (entity.type === 'MOTORCYCLE') {
          particlePoolRef.current.spawnBurst({
            x: entityScreenX,
            y: carFrontY,
            count: 14,
            color: '#c77dff',
            secondaryColor: '#ffbe0b',
            kind: 'spark',
            speedMin: 100,
            speedMax: 260,
          });
          particlePoolRef.current.spawnRing(entityScreenX, carFrontY, '#c77dff', 58, 0.28);
        } else if (entity.type === 'BIKE') {
          particlePoolRef.current.spawnBurst({
            x: entityScreenX,
            y: carFrontY,
            count: 10,
            color: '#00e5ff',
            secondaryColor: '#ffffff',
            kind: 'spark',
            speedMin: 80,
            speedMax: 210,
          });
        } else {
          particlePoolRef.current.spawnBurst({
            x: entityScreenX,
            y: carFrontY,
            count: 7,
            color: '#ff9f43',
            secondaryColor: '#ffbe0b',
            kind: 'spark',
            speedMin: 60,
            speedMax: 160,
          });
        }

        if (!multiplayerService && recordBrokenRef.current && scoreRef.current - totalPoints <= (initialBestScoreRef.current ?? -1)) {
          particlePoolRef.current.spawnBurst({
            x: W * 0.5,
            y: carFrontY - 40,
            count: 20,
            color: '#ffbe0b',
            secondaryColor: '#00e5ff',
            kind: 'confetti',
            speedMin: 100,
            speedMax: 260,
            sizeMin: 5,
            sizeMax: 9,
            lifeMin: 0.55,
            lifeMax: 1.0,
          });
        }

        if (multiplayerService) {
          multiplayerService.sendNpcHit(entity.id, player.x, player.y, player.angle, player.speed);
        }

        if (canvas) {
          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: popupText,
            color: entity.points > 0 ? popupColor : '#ff2a85',
            x: entityScreenX,
            y: carFrontY - 20,
            life: 0.85,
          });
          if (hadActiveCombo) {
            popupsRef.current.push({
              id: nextPopupIdRef.current++,
              text: 'COMBO PERDIDO!',
              color: '#ff2a85',
              x: W * 0.5,
              y: carFrontY - 46,
              life: 1.0,
            });
          }
        }

        // Speed penalty & slight deflection on hit for other cars
        if (entity.type === 'CAR') {
          player.speed *= 0.65;
          player.angle += (entityScreenX >= carScreenX ? -1 : 1) * 0.15;
        }
      } else if (
        entity.type === 'CAR' &&
        !nearMissedIdsRef.current.has(entity.id) &&
        isNearMiss({
          entityScreenX,
          entityScreenY,
          entityVisualHalfW,
          carScreenX,
          carHalfW,
          carFrontY,
          carRearY,
          carScale,
          playerSpeed: player.speed,
        })
      ) {
        nearMissedIdsRef.current.add(entity.id);
        if (comboCountRef.current > 0) {
          comboTimerRef.current = COMBO_WINDOW_SEC;
        }
        const nextScore = scoreRef.current + NEAR_MISS_POINTS;
        if (!multiplayerService) {
          if (
            initialBestScoreRef.current !== null &&
            !recordBrokenRef.current &&
            nextScore > initialBestScoreRef.current
          ) {
            recordBrokenRef.current = true;
            setRecordBroken(true);
            soundService.playNewRecordSound();
            if (canvas) {
              popupsRef.current.push({
                id: nextPopupIdRef.current++,
                text: 'NOVO RECORDE!',
                color: '#ffbe0b',
                x: W * 0.5,
                y: carFrontY - 52,
                life: 1.3,
              });
            }
          }
          scoreRef.current = nextScore;
        } else {
          scoreRef.current = nextScore;
        }
        setScore(prev => prev + NEAR_MISS_POINTS);
        player.addNitro(NEAR_MISS_NITRO_REWARD);
        soundService.playNearMissSound();
        if (canvas) {
          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: `RASPÃO! +${NEAR_MISS_POINTS}`,
            color: '#00f5d4',
            x: entityScreenX,
            y: carFrontY - 24,
            life: 0.9,
          });
        }
      }
    });

    if (nearMissedIdsRef.current.size > 40) {
      const aliveIds = new Set(entityManager.entities.map((e) => e.id));
      for (const id of nearMissedIdsRef.current) {
        if (!aliveIds.has(id)) {
          nearMissedIdsRef.current.delete(id);
        }
      }
    }

    // Update remote players and network synchronization
    remotePlayerManagerRef.current.update(dt);

    if (multiplayerService) {
      if (playerHitCooldownRef.current > 0) {
        playerHitCooldownRef.current -= dt;
      }
      if (localInvulnTimerRef.current > 0) {
        localInvulnTimerRef.current = Math.max(0, localInvulnTimerRef.current - dt);
      }
      if (lowPopWaveCooldownRef.current > 0) {
        lowPopWaveCooldownRef.current = Math.max(0, lowPopWaveCooldownRef.current - dt);
      }
      for (const [peerId, cd] of peerHitCooldownsRef.current.entries()) {
        const nextCd = cd - dt;
        if (nextCd <= 0) {
          peerHitCooldownsRef.current.delete(peerId);
        } else {
          peerHitCooldownsRef.current.set(peerId, nextCd);
        }
      }

      // Check collision between local car and remote players (aggressor takedown + leader bounty)
      const collidedPeer = remotePlayerManagerRef.current.checkCollisionWithPlayer(player.x, player.y, 24);
      const pairCooldown = collidedPeer ? (peerHitCooldownsRef.current.get(collidedPeer.id) ?? 0) : 0;
      if (collidedPeer && playerHitCooldownRef.current <= 0 && localInvulnTimerRef.current <= 0 && pairCooldown <= 0) {
        peerHitCooldownsRef.current.set(collidedPeer.id, TAKEDOWN_PAIR_COOLDOWN_SEC);
        soundService.playHitSound('CAR');
        const preCollisionSpeed = player.speed;
        shakeStateRef.current.trigger(
          getImpactShakeConfig('TAKEDOWN', Math.abs(preCollisionSpeed) / player.maxSpeed, 0, 1)
        );
        hitstopTimerRef.current = Math.max(hitstopTimerRef.current, getHitstopDuration('TAKEDOWN'));
        player.speed = -player.speed * 0.45;

        const leaderId = getCurrentMpLeaderId();
        const takedown = evaluateTakedown(
          { x: player.x, y: player.y, angle: player.angle, speed: preCollisionSpeed },
          { x: collidedPeer.x, y: collidedPeer.y, angle: collidedPeer.angle, speed: collidedPeer.speed },
          leaderId === collidedPeer.id
        );

        if (takedown.isAggressor) {
          multiplayerService.sendHit(collidedPeer.id);
          remotePlayerManagerRef.current.markInvulnerable(collidedPeer.id, TAKEDOWN_VICTIM_INVULN_SEC);
          scoreRef.current += takedown.points;
          setScore(prev => prev + takedown.points);

          particlePoolRef.current.spawnBurst({
            x: W * 0.5,
            y: H - 105,
            count: takedown.isBounty ? 24 : 14,
            color: takedown.isBounty ? '#ffbe0b' : collidedPeer.color,
            secondaryColor: '#ffffff',
            kind: takedown.isBounty ? 'confetti' : 'spark',
            speedMin: 110,
            speedMax: 300,
          });
          particlePoolRef.current.spawnRing(W * 0.5, H - 105, takedown.isBounty ? '#ffbe0b' : collidedPeer.color, 72, 0.34);

          popupsRef.current.push({
            id: nextPopupIdRef.current++,
            text: takedown.isBounty
              ? `👑 BOUNTY +${takedown.points} PTS: ${collidedPeer.name}!`
              : `+${takedown.points} PTS: ${collidedPeer.name}!`,
            color: takedown.isBounty ? '#ffbe0b' : collidedPeer.color,
            x: W * 0.5,
            y: H - 120,
            life: 1.3,
          });
        }
      }

      // Low-population safety net (Host only): refill if active scorable targets drop below 12
      if (multiplayerService.isHost && lowPopWaveCooldownRef.current <= 0 && timeLeftRef.current > 5) {
        const aliveScorable = entityManager.entities.filter(
          (e) => e.isAlive && !e.isHit && e.points > 0
        ).length;
        if (aliveScorable < 12) {
          entityManager.spawnRushWave(10, tileMap, getAllMpPlayerCoords());
          lowPopWaveCooldownRef.current = 6.0;
        }
      }

      // 25 Hz local player state broadcast
      lastNetworkSendRef.current += dt;
      if (lastNetworkSendRef.current >= 0.04) {
        lastNetworkSendRef.current = 0;
        multiplayerService.sendPlayerUpdate({
          x: player.x,
          y: player.y,
          angle: player.angle,
          speed: player.speed,
          steerVisual: player.steerVisual,
          isBraking: player.isBraking,
          score: scoreRef.current,
        });
      }

      // 15 Hz Host NPC broadcast
      if (multiplayerService.isHost) {
        lastNpcSendRef.current += dt;
        if (lastNpcSendRef.current >= 0.065) {
          lastNpcSendRef.current = 0;
          multiplayerService.sendNpcUpdate(
            entityManager.entities
              .filter(e => e.isAlive)
              .map(e => ({
                id: e.id,
                type: e.type,
                x: e.x,
                y: e.y,
                z: e.z,
                angle: e.angle,
                speed: e.speed,
                isHit: e.isHit,
                color: e.color,
              }))
          );
        }
      }
    }
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const player = playerRef.current;
    const tileMap = tileMapRef.current;
    const entityManager = entityManagerRef.current;

    // 3D Camera parameters (shared with collision projection)
    const { camAngle, camX, camY, camHeight, baseHorizonY, focalLength } = getCameraParams(
      H,
      player,
      tileMap
    );

    const shakeOffset = shakeStateRef.current.getOffset();
    const shakeX = shakeOffset.x;
    const shakeY = shakeOffset.y;
    const horizonY = baseHorizonY + Math.round(player.bounceOffset * 0.5) + shakeY;

    ctx.save();
    if (shakeX !== 0) {
      ctx.translate(shakeX, 0);
    }

    // 1. Draw Sky, Parallax Horizon & Mode 7 Ground Plane
    tileMap.drawSkyAndGround(ctx, camX, camY, camAngle, camHeight, horizonY, focalLength, W, H);

    // 2. Collect and Depth-Sort 3D Buildings, Roadside Neon Props & 3D Entities
    const buildingDrawables = tileMap.getVisibleBuildingDrawables(
      camX,
      camY,
      camAngle,
      camHeight,
      horizonY,
      focalLength,
      W
    );
    const entityDrawables = entityManager.getVisibleEntityDrawables(
      camX,
      camY,
      camAngle,
      camHeight,
      horizonY,
      focalLength,
      W
    );
    const currentLeaderId = getCurrentMpLeaderId();
    const remoteDrawables = remotePlayerManagerRef.current.getVisibleDrawables(
      camX,
      camY,
      camAngle,
      camHeight,
      horizonY,
      focalLength,
      W,
      currentLeaderId
    );

    const allDrawables = [...buildingDrawables, ...entityDrawables, ...remoteDrawables];
    allDrawables.sort((a, b) => b.depth - a.depth);
    for (const item of allDrawables) {
      item.draw(ctx);
    }

    // 3. Draw Player Car in Top Gear 3000 Behind-the-Car Perspective (blink while invulnerable)
    if (localInvulnTimerRef.current > 0) {
      ctx.save();
      ctx.globalAlpha = Math.floor(localInvulnTimerRef.current * 12) % 2 === 0 ? 0.5 : 1;
      player.drawRearView(ctx, W, H);
      ctx.restore();
    } else {
      player.drawRearView(ctx, W, H);
    }

    // Subtle radial edge speed lines during Nitro or Drift Release Boost
    if (player.isNitroActive || player.driftBoostTimer > 0) {
      ctx.save();
      const lineColor = player.isNitroActive ? 'rgba(0, 229, 255, 0.55)' : 'rgba(255, 190, 11, 0.55)';
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = player.isNitroActive ? 2.5 : 2;
      const cx = W * 0.5;
      const cy = baseHorizonY + 40;
      const lineCount = 14;
      const phase = player.wheelPhase * 1.4;
      for (let i = 0; i < lineCount; i++) {
        const angle = (i / lineCount) * Math.PI * 2 + Math.sin(phase + i) * 0.04;
        const innerR = Math.min(W, H) * (0.42 + ((i * 19 + phase * 3) % 10) * 0.015);
        const outerR = Math.max(W, H) * 0.72;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
        ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Draw Pooled Impact/Spray/Confetti Particles
    particlePoolRef.current.draw(ctx);

    // 5. Draw Floating Hit Score Popups
    for (const p of popupsRef.current) {
      ctx.save();
      ctx.font = 'bold 16px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#09051d';
      ctx.fillText(p.text, p.x + 2, p.y + 2);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }

    ctx.restore();

    // 5. RADAR MINIMAP (with 3D Camera View Cone)
    const isSmallScreen = H < 520;
    const mapW = isSmallScreen ? 95 : 150;
    const mapH = isSmallScreen ? 95 : 150;
    const mapX = W - mapW - (isSmallScreen ? 12 : 20);
    const mapY = isSmallScreen ? 12 : 20;

    const { scaleX, scaleY } = tileMap.drawMinimap(ctx, mapX, mapY, mapW, mapH);

    // Entity dots on radar minimap (color-coded & sized by target type, gold beacon for VIP)
    entityManager.entities.forEach(e => {
      if (!e.isAlive || e.isHit) return;
      const ex = mapX + e.x * scaleX;
      const ey = mapY + e.y * scaleY;
      const style = getRadarEntityStyle(e.type, radarPulseRef.current);

      if (e.isGoldenVip) {
        const pulseR = 5.5 + Math.sin(radarPulseRef.current * 8) * 2;
        ctx.strokeStyle = '#ffbe0b';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(ex, ey, pulseR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffbe0b';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      if (style.ringColor && style.ringRadius) {
        ctx.strokeStyle = style.ringColor;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ex, ey, style.ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = style.color;
      ctx.beginPath();
      ctx.arc(ex, ey, style.radius, 0, Math.PI * 2);
      ctx.fill();
    });

    // Remote player dots on radar minimap
    remotePlayerManagerRef.current.drawMinimap(ctx, mapX, mapY, scaleX, scaleY, currentLeaderId);

    // Camera FOV Cone on radar minimap
    const px = mapX + player.x * scaleX;
    const py = mapY + player.y * scaleY;
    const coneLen = isSmallScreen ? 20 : 30;
    const fovHalf = 0.55;
    ctx.fillStyle = 'rgba(0, 229, 255, 0.35)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(camAngle - fovHalf) * coneLen, py + Math.sin(camAngle - fovHalf) * coneLen);
    ctx.lineTo(px + Math.cos(camAngle + fovHalf) * coneLen, py + Math.sin(camAngle + fovHalf) * coneLen);
    ctx.closePath();
    ctx.fill();

    // Player dot on radar minimap
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Update Top Gear 3000 HUD Tachometer, Gear & Speed via Refs (scaled to realistic city KM/H)
    const rawSpeed = Math.abs(player.speed);
    const displayKmh = Math.round(rawSpeed * 0.28); // ~98 KM/H at cruising maxSpeed (350), ~108 KM/H with boost
    const gearThresholds = [22, 45, 68, 90, 155];
    let gearIdx = 0;
    while (gearIdx < gearThresholds.length - 1 && displayKmh > gearThresholds[gearIdx]) {
      gearIdx++;
    }
    const gearNum = player.speed < -5 ? 'R' : (gearIdx + 1).toString();
    const prevThreshold = gearIdx === 0 ? 0 : gearThresholds[gearIdx - 1];
    const gearSpan = gearThresholds[gearIdx] - prevThreshold;
    const rpmPct =
      rawSpeed < 2
        ? 0
        : Math.min(100, Math.max(15, Math.round(((displayKmh - prevThreshold) / gearSpan) * 100)));

    if (speedTextRef.current) {
      speedTextRef.current.textContent = `${displayKmh.toString().padStart(3, '0')} KM/H`;
    }
    if (gearTextRef.current) {
      gearTextRef.current.textContent = `G${gearNum}`;
    }
    if (rpmFillRef.current) {
      rpmFillRef.current.style.width = `${rpmPct}%`;
    }
    if (comboBarFillRef.current) {
      const comboPct = Math.max(0, Math.min(100, (comboTimerRef.current / COMBO_WINDOW_SEC) * 100));
      comboBarFillRef.current.style.width = `${comboPct}%`;
    }

    const nitroPct = Math.round((player.nitro / NITRO_MAX) * 100);
    const nitroReady = player.nitro >= NITRO_MIN_TO_ACTIVATE;
    if (nitroFillRef.current) {
      nitroFillRef.current.style.width = `${nitroPct}%`;
      nitroFillRef.current.classList.toggle('is-active', player.isNitroActive);
      nitroFillRef.current.classList.toggle('is-ready', !player.isNitroActive && nitroReady);
    }
    if (nitroLabelRef.current) {
      nitroLabelRef.current.textContent = player.isNitroActive ? '⚡ BOOST!' : '⚡ NITRO';
    }
    if (surfaceBadgeRef.current) {
      const surfaceProfile = getSurfaceProfile(player.currentSurface);
      if (surfaceProfile.badge) {
        surfaceBadgeRef.current.textContent = surfaceProfile.badge;
        surfaceBadgeRef.current.style.display = 'inline-block';
      } else {
        surfaceBadgeRef.current.textContent = '';
        surfaceBadgeRef.current.style.display = 'none';
      }
    }
    if (nitroBtnRef.current) {
      nitroBtnRef.current.classList.toggle('is-active', player.isNitroActive);
      nitroBtnRef.current.classList.toggle('is-ready', !player.isNitroActive && nitroReady);
    }
    if (driftBtnRef.current) {
      driftBtnRef.current.classList.toggle('is-drifting', player.isDrifting);
      driftBtnRef.current.classList.toggle('tier-1', player.isDrifting && player.driftTier === 1);
      driftBtnRef.current.classList.toggle('tier-2', player.isDrifting && player.driftTier === 2);
    }
  };

  useGameLoop(update, draw, isPaused);

  return (
    <div ref={containerRef} className="game-view-container">
      <canvas
        ref={canvasRef}
        width={dimensions.width}
        height={dimensions.height}
        className="game-canvas"
      />

      {showControls && (
        <div
          className="controls-overlay"
          onClick={() => {
            soundService.playUiSound();
            dismissControlsOverlay();
          }}
        >
          <div className="controls-card">
            <h3>TOP GEAR 3000 MODE</h3>
            <p className="controls-title">CONTROLS (AUTO-GAS)</p>
            <p><strong>A / D</strong> or <strong>LEFT / RIGHT ARROWS</strong> TO STEER</p>
            <p><strong>HOLD LEFT / RIGHT SCREEN</strong> TO STEER (TOUCH/MOUSE)</p>
            <p><strong>W / UP</strong> GAS &bull; <strong>S / DOWN / 2-FINGER TOUCH</strong> BRAKE / REV</p>
            <p><strong>SHIFT / ⚡</strong> NITRO &bull; <strong>SPACE / 🌀</strong> DRIFT</p>
            <p><strong>ESC / P</strong> PAUSE</p>

            <div className="scoring-guide">
              <p className="scoring-title">TARGET DATA</p>
              <div className="score-item person">PERSON: <span className="pts">+1 PT</span></div>
              <div className="score-item bike">BIKE: <span className="pts">+2 PTS</span></div>
              <div className="score-item motorcycle">MOTORCYCLE: <span className="pts">+5 PTS</span></div>
              <div className="score-item car">TRAFFIC CAR: <span className="pts penalty">-5 PTS</span></div>
              <div className="score-item near-miss">NEAR-MISS (CAR): <span className="pts">+2 PTS</span></div>
            </div>

            <p className="hint">Tap or press any key to launch (ESC / P to pause)</p>
          </div>
        </div>
      )}

      {!showControls && countdownStep !== null && !soloFinalResults && !mpFinalResults && (
        <div className="countdown-overlay" aria-live="assertive">
          <div className={`countdown-digit ${countdownStep === 'GO' ? 'is-go' : ''}`}>
            {countdownStep === 'GO' ? 'GO!' : countdownStep}
          </div>
        </div>
      )}

      {!showControls && comboState.hits >= 1 && !soloFinalResults && !mpFinalResults && (
        <div
          className={`combo-hud tier-${comboState.multiplier} ${comboState.isOverdrive ? 'is-overdrive' : ''}`}
          data-testid="combo-hud"
          aria-live="polite"
        >
          <div className="combo-hud-top">
            <span className="combo-mult-label">
              {comboState.isOverdrive ? 'x5 OVERDRIVE' : `COMBO x${comboState.multiplier}`}
            </span>
            <span className="combo-hits-badge">
              {comboState.hits} {comboState.hits === 1 ? 'HIT' : 'HITS'}
            </span>
          </div>
          <div className="combo-bar-track">
            <div ref={comboBarFillRef} className="combo-bar-fill" />
          </div>
        </div>
      )}

      {!showControls && !soloFinalResults && !mpFinalResults && (
        <div className="radar-legend" aria-label="Legenda do radar">
          <span className="radar-legend-item">
            <span className="radar-dot person" />+1
          </span>
          <span className="radar-legend-item">
            <span className="radar-dot bike" />+2
          </span>
          <span className="radar-legend-item">
            <span className="radar-dot moto" />+5
          </span>
          <span className="radar-legend-item">
            <span className="radar-dot car" />-5
          </span>
        </div>
      )}

      {!multiplayerService && isManualPaused && !soloFinalResults && (
        <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="Jogo Pausado">
          <div className="pause-card">
            <h2 className="pause-title">JOGO PAUSADO</h2>
            <div className="pause-actions">
              <button
                className="pause-action-btn resume-btn"
                onClick={() => {
                  soundService.playUiSound();
                  resumeGame(true);
                }}
              >
                CONTINUAR
              </button>
              <button
                className="pause-action-btn restart-btn"
                onClick={handleSoloPlayAgain}
              >
                REINICIAR
              </button>
              <button
                className="pause-action-btn menu-btn-pause"
                onClick={() => {
                  soundService.playUiSound();
                  soundService.stopBackgroundMusic();
                  if (onBackToMenu) {
                    onBackToMenu();
                    return;
                  }
                  onGameOverRef.current(scoreRef.current);
                }}
              >
                VOLTAR AO MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {soloFinalResults && (
        <div className="solo-results-overlay" role="dialog" aria-modal="true" aria-label="Fim da Corrida">
          <div className="solo-results-card">
            <h2 className="solo-results-title">FIM DA CORRIDA!</h2>
            <div className="solo-results-hero">
              <div className={`solo-grade-badge grade-${soloFinalResults.grade.toLowerCase()}`}>
                NOTA {soloFinalResults.grade}
              </div>
              <div className="solo-final-score">{soloFinalResults.score} PTS</div>
            </div>

            {soloFinalResults.isNewRecord ? (
              <div className="solo-record-badge">🏆 NOVO RECORDE!</div>
            ) : soloFinalResults.previousBest !== null ? (
              <p className="solo-prev-best">RECORDE ANTERIOR: {soloFinalResults.previousBest} PTS</p>
            ) : null}

            <div className="solo-title-box">
              <div className="solo-award-title">{soloFinalResults.title}</div>
              <div className="solo-award-subtitle">{soloFinalResults.titleSubtitle}</div>
            </div>

            <div className="solo-stats-grid">
              <div className="solo-stat-item">
                <span className="solo-stat-label">PEDESTRES</span>
                <span className="solo-stat-value">{soloFinalResults.stats.persons}</span>
              </div>
              <div className="solo-stat-item">
                <span className="solo-stat-label">BIKES</span>
                <span className="solo-stat-value">{soloFinalResults.stats.bikes}</span>
              </div>
              <div className="solo-stat-item">
                <span className="solo-stat-label">MOTOS</span>
                <span className="solo-stat-value">{soloFinalResults.stats.motorcycles}</span>
              </div>
              <div className="solo-stat-item">
                <span className="solo-stat-label">CARROS</span>
                <span className="solo-stat-value penalty">{soloFinalResults.stats.cars}</span>
              </div>
              <div className="solo-stat-item">
                <span className="solo-stat-label">MAIOR COMBO</span>
                <span className="solo-stat-value">x{soloFinalResults.stats.maxCombo}</span>
              </div>
              <div className="solo-stat-item">
                <span className="solo-stat-label">TURBO START</span>
                <span className="solo-stat-value">
                  {soloFinalResults.stats.turboStart ? 'SIM ⚡' : 'NÃO'}
                </span>
              </div>
            </div>

            <div className="solo-results-actions">
              <button className="solo-rematch-btn" onClick={handleSoloPlayAgain}>
                JOGAR NOVAMENTE 🏁
              </button>
              <button
                className="solo-menu-btn"
                onClick={() => {
                  soundService.playUiSound();
                  soundService.stopBackgroundMusic();
                  if (onBackToMenu) {
                    onBackToMenu();
                    return;
                  }
                  onGameOverRef.current(soloFinalResults.score);
                }}
              >
                VOLTAR AO MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {multiplayerService && (
        <>
          <div className="mp-hud-banner">
            <span className="mp-hud-title">ONLINE P2P</span>
            <span className="mp-hud-code">SALA: {multiplayerService.roomId}</span>
            <span className="mp-hud-peers">👥 {peerCount}</span>
            <span
              ref={pingBadgeRef}
              className="mp-hud-ping"
              title="Latência da conexão P2P (Round-Trip Time)"
            >
              📶 --
            </span>
          </div>

          <div className="mp-score-leaderboard">
            <div className="mp-leaderboard-header">PLACAR AO VIVO</div>
            <div className="mp-leaderboard-list">
              {liveMpScores.map((racer, idx) => {
                const isLiveLeader = getLeaderPlayerId(liveMpScores) === racer.id;
                return (
                <div
                  key={racer.id}
                  className={`mp-leaderboard-row ${racer.isLocal ? 'is-local' : ''} ${racer.isDisconnected ? 'is-disconnected' : ''}`}
                >
                  <span className="mp-lb-rank">#{idx + 1}</span>
                  <span
                    className="mp-lb-color"
                    style={{ backgroundColor: racer.isDisconnected ? '#666666' : racer.color }}
                  />
                  <span className="mp-lb-name">
                    {isLiveLeader ? '👑 ' : ''}
                    {racer.name}
                    {racer.isLocal ? ' (VOCÊ)' : racer.isDisconnected ? ' [OFF]' : ''}
                  </span>
                  <span className="mp-lb-score">{racer.score}</span>
                </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {mpFinalResults && (
        <div className="mp-results-overlay">
          <div className="mp-results-card">
            <h2 className="mp-results-title">FIM DA CORRIDA!</h2>
            <div className={`mp-results-badge ${mpFinalResults.rank === 1 ? 'gold' : ''}`}>
              {mpFinalResults.rank === 1 ? '🏆 1º LUGAR! CAMPEÃO!' : `🏁 ${mpFinalResults.rank}º LUGAR`}
            </div>
            <p className="mp-results-sub">PLACAR MULTIPLAYER &bull; SALA {multiplayerService?.roomId}</p>

            <table className="mp-final-table">
              <thead>
                <tr>
                  <th>POS</th>
                  <th>PILOTO</th>
                  <th>PONTOS</th>
                </tr>
              </thead>
              <tbody>
                {mpFinalResults.racers.map((r, i) => (
                  <tr
                    key={r.id}
                    className={`${r.isLocal ? 'highlight-local' : ''} ${r.isDisconnected ? 'is-disconnected' : ''}`}
                  >
                    <td className="mp-rank-col">#{i + 1}</td>
                    <td className="mp-name-col">
                      <span
                        className="mp-lb-color"
                        style={{ backgroundColor: r.isDisconnected ? '#666666' : r.color }}
                      />
                      <span>
                        {r.name} {r.isLocal ? '(VOCÊ)' : r.isDisconnected ? '(DESCONECTADO)' : ''}
                      </span>
                    </td>
                    <td className="mp-score-col">{r.score} PTS</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mp-results-actions">
              {multiplayerService?.isHost ? (
                <button
                  className="mp-rematch-btn"
                  onClick={handlePlayAgain}
                >
                  JOGAR NOVAMENTE 🏁
                </button>
              ) : (
                <div className="mp-waiting-rematch">
                  ⏳ AGUARDANDO O HOST INICIAR NOVA CORRIDA...
                </div>
              )}

              <button
                className="mp-leave-btn"
                onClick={() => {
                  soundService.playUiSound();
                  if (multiplayerService) {
                    multiplayerService.leave();
                  }
                  if (onBackToMenu) {
                    onBackToMenu();
                  } else {
                    onGameOver(score);
                  }
                }}
              >
                VOLTAR AO MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {showRotatePrompt && dimensions.height > dimensions.width && (
        <div className="rotate-prompt-overlay" onClick={() => setShowRotatePrompt(false)}>
          <div className="rotate-prompt-card" onClick={(e) => e.stopPropagation()}>
            <div className="rotate-icon-anim">📱 ➔ 📲</div>
            <h3>MODO HORIZONTAL</h3>
            <p>Gire o seu celular para a posição horizontal (paisagem) para a melhor experiência!</p>
            <button
              className="rotate-confirm-btn"
              onClick={() => setShowRotatePrompt(false)}
            >
              ENTENDI 👍
            </button>
          </div>
        </div>
      )}

      <div className="game-hud bottom">
        <div className="hud-group">
          {multiplayerService ? (
            <div className="hud-item score mp-score-hud">
              <span className="mp-hud-rank-label">
                RANK #{Math.max(1, liveMpScores.findIndex((r) => r.isLocal) + 1)}
              </span>
              <span className="mp-hud-score-val">{score} PTS</span>
            </div>
          ) : (
            <div className="hud-item score">
              <span>SCORE: {score}</span>
              {initialBestScoreRef.current !== null && (
                <span className={`best-score-label ${recordBroken ? 'is-new-record' : ''}`}>
                  {recordBroken ? '★ NEW BEST!' : `BEST: ${initialBestScoreRef.current}`}
                </span>
              )}
            </div>
          )}
          <div className="hud-item speed">
            <div className="tach-row">
              <span ref={gearTextRef} className="gear-badge">G1</span>
              <span ref={speedTextRef}>000 KM/H</span>
            </div>
            <div className="rpm-bar-track">
              <div ref={rpmFillRef} className="rpm-bar-fill" />
            </div>
            <div className="nitro-meter">
              <div className="nitro-meter-row">
                <span ref={nitroLabelRef} className="nitro-label">⚡ NITRO</span>
                <span ref={surfaceBadgeRef} className="surface-chip" data-testid="surface-chip" />
              </div>
              <div className="nitro-bar-track">
                <div ref={nitroFillRef} className="nitro-bar-fill is-ready" data-testid="nitro-bar-fill" />
              </div>
            </div>
          </div>
        </div>
        {!showControls && !soloFinalResults && !mpFinalResults && !isManualPaused && (
          <div className="driving-actions-bar" aria-label="Ações de direção">
            <button
              ref={driftBtnRef}
              type="button"
              className="drive-action-btn drift-btn"
              aria-label="Drift"
              onTouchStart={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ drift: true });
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ drift: false });
              }}
              onTouchCancel={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ drift: false });
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ drift: true });
              }}
              onMouseUp={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ drift: false });
              }}
              onMouseLeave={() => {
                inputRef.current?.setManualActions({ drift: false });
              }}
            >
              🌀 DRIFT
            </button>
            <button
              ref={nitroBtnRef}
              type="button"
              className="drive-action-btn nitro-btn is-ready"
              aria-label="Nitro"
              onTouchStart={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ nitro: true });
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ nitro: false });
              }}
              onTouchCancel={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ nitro: false });
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ nitro: true });
              }}
              onMouseUp={(e) => {
                e.stopPropagation();
                inputRef.current?.setManualActions({ nitro: false });
              }}
              onMouseLeave={() => {
                inputRef.current?.setManualActions({ nitro: false });
              }}
            >
              ⚡ NITRO
            </button>
          </div>
        )}
        <div className="hud-group right">
          <div className="hud-item timer">TIME: {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}</div>
          <div className="hud-actions-row">
            {!multiplayerService && (
              <button
                className="pause-btn"
                title="Pausar Jogo (Esc/P)"
                aria-label="Pausar Jogo"
                onClick={() => {
                  if (showControlsRef.current || soloFinalResultsRef.current) return;
                  soundService.playUiSound();
                  if (isPausedRef.current) {
                    resumeGame(true);
                  } else {
                    pauseGame('MANUAL');
                  }
                }}
              >
                ⏸️
              </button>
            )}
            <button
              className="mute-btn"
              title="Alternar Áudio"
              aria-label="Alternar Áudio"
              onClick={handleToggleMute}
            >
              {isMuted ? '🔇' : '🔊'}
            </button>
            <button
              className="orientation-btn"
              title="Alternar Orientação Horizontal"
              aria-label="Alternar Orientação Horizontal"
              onClick={handleToggleOrientation}
            >
              🔄
            </button>
            <button
              className="quit-btn"
              onClick={() => {
                soundService.playUiSound();
                if (multiplayerService) {
                  multiplayerService.leave();
                }
                if (onBackToMenu) {
                  onBackToMenu();
                  return;
                }
                onGameOver(score);
              }}
            >
              {multiplayerService ? 'SAIR' : 'ABORT'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
