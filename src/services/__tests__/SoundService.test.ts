import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { soundService } from '../SoundService';

describe('SoundService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    soundService.setMuted(false);
    localStorage.clear();
    soundService.stopBackgroundMusic();
    vi.useRealTimers();
  });

  it('plays UI sound and all collision hit sound types without throwing', () => {
    expect(() => soundService.playUiSound()).not.toThrow();
    expect(() => soundService.playHitSound('PERSON')).not.toThrow();
    expect(() => soundService.playHitSound('BIKE')).not.toThrow();
    expect(() => soundService.playHitSound('MOTORCYCLE')).not.toThrow();
    expect(() => soundService.playHitSound('CAR')).not.toThrow();
    expect(() => soundService.playHitSound('WALL')).not.toThrow();
  });

  it('runs the synthwave-rock Top Gear 3000 sequencer and modulates 5-gear engine sound', () => {
    soundService.startBackgroundMusic();

    // Advance through all 128 sequencer steps (8 bars)
    vi.advanceTimersByTime(16000);

    // Update engine across gears 1..5, reverse, braking, and steering
    soundService.updateEngineSound(40, 0, false);
    soundService.updateEngineSound(180, -0.5, false);
    soundService.updateEngineSound(340, 0.8, true);

    soundService.stopBackgroundMusic();
  });

  it('eases music intensity toward capped BPM targets, schedules extra hats, and resets on stop', () => {
    soundService.startBackgroundMusic();
    const ctx = (soundService as unknown as { audioCtx: AudioContext }).audioCtx;
    const hat = vi.spyOn(soundService as unknown as {
      playHat(time: number, volume: number): void;
    }, 'playHat');
    const initialTime = ctx.currentTime;
    const advance = (ticks: number) => {
      for (let tick = 0; tick < ticks; tick++) {
        // The shared AudioContext mock has a stationary clock.
        Reflect.set(ctx, 'currentTime', ctx.currentTime + 0.025);
        vi.advanceTimersByTime(25);
      }
    };

    try {
      expect(soundService.getCurrentBpm()).toBe(126);
      advance(80);
      expect(hat).toHaveBeenCalled();
      expect(hat.mock.calls.every(([, volume]) => volume === 0.015 || volume === 0.028)).toBe(true);
      const normalHatCount = hat.mock.calls.length;
      hat.mockClear();

      soundService.setMusicIntensity({ speedRatio: 1, isOverdrive: true, isFinalRush: true, isNitroActive: true });
      expect(soundService.getCurrentBpm()).toBe(126);
      advance(1);
      expect(soundService.getCurrentBpm()).toBe(130);
      advance(79);
      expect(soundService.getCurrentBpm()).toBe(146);
      expect(hat.mock.calls.length).toBeGreaterThan(normalHatCount);
      expect(hat).toHaveBeenCalledWith(expect.any(Number), 0.018);
      expect(hat).toHaveBeenCalledWith(expect.any(Number), 0.028);

      const intensityCases = [
        [{ speedRatio: 2 }, 132],
        [{ speedRatio: 0.5 }, 129],
        [{ speedRatio: -1 }, 126],
        [{ isOverdrive: true }, 132],
        [{ isFinalRush: true }, 131],
        [{ isNitroActive: true }, 129],
        [{}, 126],
      ] as const;
      for (const [params, bpm] of intensityCases) {
        soundService.setMusicIntensity(params);
        advance(40);
        expect(soundService.getCurrentBpm()).toBe(bpm);
      }

      soundService.setMusicIntensity({ speedRatio: 2, isOverdrive: true, isFinalRush: true, isNitroActive: true });
      advance(40);
      expect(soundService.getCurrentBpm()).toBe(146);
      soundService.stopBackgroundMusic();
      expect(soundService.getCurrentBpm()).toBe(126);
      hat.mockClear();
      advance(40);
      expect(hat).not.toHaveBeenCalled();
      soundService.startBackgroundMusic();
      expect(soundService.getCurrentBpm()).toBe(126);
      advance(40);
      expect(soundService.getCurrentBpm()).toBe(126);
      expect(hat).toHaveBeenCalled();
      expect(hat.mock.calls.every(([, volume]) => volume === 0.015 || volume === 0.028)).toBe(true);
    } finally {
      soundService.stopBackgroundMusic();
      Reflect.set(ctx, 'currentTime', initialTime);
      hat.mockRestore();
    }
  });

  it('pauses and resumes background music, engine nodes, and AudioContext on tab visibility changes', () => {
    soundService.startBackgroundMusic();
    const ctx = (soundService as unknown as { audioCtx: AudioContext }).audioCtx;

    vi.advanceTimersByTime(500);
    expect(ctx.createOscillator).toHaveBeenCalled();

    vi.mocked(ctx.createOscillator).mockClear();
    vi.mocked(ctx.suspend).mockClear();

    soundService.pauseBackgroundMusic();
    expect(ctx.suspend).toHaveBeenCalledTimes(1);

    // Sequencer interval must not allocate audio nodes while paused
    vi.advanceTimersByTime(1000);
    expect(ctx.createOscillator).not.toHaveBeenCalled();

    vi.mocked(ctx.resume).mockClear();
    soundService.resumeBackgroundMusic();
    expect(ctx.resume).toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(ctx.createOscillator).toHaveBeenCalled();

    // After explicit stop, resumeBackgroundMusic should remain a no-op
    soundService.stopBackgroundMusic();
    vi.mocked(ctx.resume).mockClear();
    vi.mocked(ctx.createOscillator).mockClear();
    soundService.resumeBackgroundMusic();
    expect(ctx.resume).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(ctx.createOscillator).not.toHaveBeenCalled();
  });

  it('persists mute state and suppresses UI, hit, engine, and music audio while muted', () => {
    soundService.startBackgroundMusic();
    const ctx = (soundService as unknown as { audioCtx: AudioContext }).audioCtx;
    vi.mocked(ctx.createOscillator).mockClear();

    expect(soundService.isMuted()).toBe(false);
    const muted = soundService.toggleMute();
    expect(muted).toBe(true);
    expect(localStorage.getItem('atropelis_muted')).toBe('true');

    soundService.playUiSound();
    soundService.playHitSound('PERSON');
    soundService.updateEngineSound(200, 0, false);
    vi.advanceTimersByTime(500);
    expect(ctx.createOscillator).not.toHaveBeenCalled();

    const unmuted = soundService.toggleMute();
    expect(unmuted).toBe(false);
    expect(localStorage.getItem('atropelis_muted')).toBe('false');
    // Unmuting while music is playing restarts engine oscillators
    expect(ctx.createOscillator).toHaveBeenCalled();
  });

  it('persists mute state under atropelis_beta_muted when VITE_APP_ENV is beta', () => {
    vi.stubEnv('VITE_APP_ENV', 'beta');
    soundService.setMuted(true);
    expect(localStorage.getItem('atropelis_beta_muted')).toBe('true');
    expect(localStorage.getItem('atropelis_muted')).toBeNull();

    soundService.setMuted(false);
    expect(localStorage.getItem('atropelis_beta_muted')).toBe('false');
  });

  it('plays countdown, turbo start, and new record sounds and suppresses them when muted', () => {
    soundService.playCountdownBeep(false);
    const ctx = (soundService as unknown as { audioCtx: AudioContext }).audioCtx;
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.playCountdownBeep(true);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.playTurboStartSound();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.playNewRecordSound();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.setMuted(true);
    soundService.playCountdownBeep(false);
    soundService.playCountdownBeep(true);
    soundService.playTurboStartSound();
    soundService.playNewRecordSound();
    expect(ctx.createOscillator).not.toHaveBeenCalled();
  });

  it('scales hit chime pitch along the pentatonic scale, adds overdrive note on combo >= 11, and plays combo break sound', () => {
    soundService.playHitSound('PERSON', 1);
    const ctx = (soundService as unknown as { audioCtx: AudioContext }).audioCtx;
    const capturedOscs: Array<{ frequency: { setValueAtTime: ReturnType<typeof vi.fn> } }> = [];
    const origCreateOsc = vi.mocked(ctx.createOscillator).getMockImplementation();

    vi.mocked(ctx.createOscillator).mockImplementation(() => {
      const osc = origCreateOsc
        ? origCreateOsc()
        : ({
            type: 'sine',
            frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
            connect: vi.fn(),
            disconnect: vi.fn(),
            start: vi.fn(),
            stop: vi.fn(),
          } as unknown as OscillatorNode);
      capturedOscs.push(osc as unknown as { frequency: { setValueAtTime: ReturnType<typeof vi.fn> } });
      return osc;
    });

    const getLastStartFreq = () => {
      const last = capturedOscs.at(-1)!;
      const firstCall = last.frequency.setValueAtTime.mock.calls[0];
      return firstCall ? (firstCall[0] as number) : 0;
    };

    // PERSON: combo 5 must pitch higher than combo 1
    capturedOscs.length = 0;
    soundService.playHitSound('PERSON', 1);
    const personFreq1 = getLastStartFreq();
    capturedOscs.length = 0;
    soundService.playHitSound('PERSON', 5);
    const personFreq5 = getLastStartFreq();
    expect(personFreq5).toBeGreaterThan(personFreq1);

    // BIKE: combo 5 must pitch higher than combo 1
    capturedOscs.length = 0;
    soundService.playHitSound('BIKE', 1);
    const bikeFreq1 = getLastStartFreq();
    capturedOscs.length = 0;
    soundService.playHitSound('BIKE', 5);
    const bikeFreq5 = getLastStartFreq();
    expect(bikeFreq5).toBeGreaterThan(bikeFreq1);

    // MOTORCYCLE: osc[0] is thud, osc[1..] are chime notes (2 at combo 1, 3 at combo 11 overdrive)
    capturedOscs.length = 0;
    soundService.playHitSound('MOTORCYCLE', 1);
    const motoCount1 = capturedOscs.length;
    const motoFreq1 = capturedOscs[1].frequency.setValueAtTime.mock.calls[0][0] as number;

    capturedOscs.length = 0;
    soundService.playHitSound('MOTORCYCLE', 11);
    const motoCount11 = capturedOscs.length;
    const motoFreq11 = capturedOscs[1].frequency.setValueAtTime.mock.calls[0][0] as number;
    expect(motoCount11).toBe(motoCount1 + 1);
    expect(motoFreq11).toBeGreaterThan(motoFreq1);

    // Combo break sound creates 2 oscillators and is suppressed when muted
    capturedOscs.length = 0;
    soundService.playComboBreakSound();
    expect(capturedOscs.length).toBe(2);

    capturedOscs.length = 0;
    soundService.setMuted(true);
    soundService.playComboBreakSound();
    expect(capturedOscs.length).toBe(0);
  });

  it('plays Nitro, Drift Boost (tier 1 & 2), Near-Miss sounds, modulates engine for nitro/drift, and suppresses when muted', () => {
    soundService.playNitroSound();
    const ctx = (soundService as unknown as { audioCtx: AudioContext }).audioCtx;
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.playDriftBoostSound(1);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.playDriftBoostSound(2);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(3);

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.playNearMissSound();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(1);

    soundService.startBackgroundMusic();
    soundService.updateEngineSound(420, 0.5, false, true, false);
    soundService.updateEngineSound(300, -0.8, false, false, true);
    soundService.stopBackgroundMusic();

    vi.mocked(ctx.createOscillator).mockClear();
    soundService.setMuted(true);
    soundService.playNitroSound();
    soundService.playDriftBoostSound(1);
    soundService.playDriftBoostSound(2);
    soundService.playNearMissSound();
    expect(ctx.createOscillator).not.toHaveBeenCalled();
  });
});
