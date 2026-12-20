import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LocalStorageService } from '../LocalStorageService';

describe('LocalStorageService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('saves and retrieves pilot name', () => {
    expect(LocalStorageService.getName()).toBeNull();
    LocalStorageService.saveName('MAVERICK');
    expect(LocalStorageService.getName()).toBe('MAVERICK');
  });

  it('saves scores sorted descending and clears scores', () => {
    LocalStorageService.saveName('PILOT1');
    LocalStorageService.saveScore(15);
    LocalStorageService.saveScore(42);
    LocalStorageService.saveScore(8);

    const scores = LocalStorageService.getScores();
    expect(scores.length).toBe(3);
    expect(scores.map(s => s.points)).toEqual([42, 15, 8]);
    expect(scores[0].name).toBe('PILOT1');

    LocalStorageService.clearScores();
    expect(LocalStorageService.getScores()).toEqual([]);
  });

  it('handles corrupted localStorage JSON gracefully', () => {
    localStorage.setItem('atropelis_scores', '{invalid-json');
    expect(LocalStorageService.getScores()).toEqual([]);
  });

  it('saves, retrieves, and clears multiplayer scores independently of solo scores', () => {
    LocalStorageService.saveName('VIPER');
    LocalStorageService.saveScore(100);

    LocalStorageService.saveMultiplayerScore(50, 2, 4);
    LocalStorageService.saveMultiplayerScore(85, 1, 3);

    const soloScores = LocalStorageService.getScores();
    const mpScores = LocalStorageService.getMultiplayerScores();

    expect(soloScores.length).toBe(1);
    expect(soloScores[0].points).toBe(100);

    expect(mpScores.length).toBe(2);
    expect(mpScores[0].points).toBe(85);
    expect(mpScores[0].rank).toBe(1);
    expect(mpScores[0].playersCount).toBe(3);
    expect(mpScores[0].name).toBe('VIPER');

    expect(mpScores[1].points).toBe(50);
    expect(mpScores[1].rank).toBe(2);

    LocalStorageService.clearMultiplayerScores();
    expect(LocalStorageService.getMultiplayerScores()).toEqual([]);
    // Solo scores should remain untouched
    expect(LocalStorageService.getScores().length).toBe(1);

    // Corrupted JSON in multiplayer storage
    localStorage.setItem('atropelis_mp_scores', 'bad-data');
    expect(LocalStorageService.getMultiplayerScores()).toEqual([]);
  });

  it('isolates beta localStorage keys from production keys when VITE_APP_ENV is beta', () => {
    LocalStorageService.saveName('PROD_PILOT');
    LocalStorageService.saveScore(100);
    LocalStorageService.saveMultiplayerScore(90, 1, 2);

    vi.stubEnv('VITE_APP_ENV', 'beta');

    expect(LocalStorageService.getName()).toBeNull();
    expect(LocalStorageService.getScores()).toEqual([]);
    expect(LocalStorageService.getMultiplayerScores()).toEqual([]);

    LocalStorageService.saveName('BETA_PILOT');
    LocalStorageService.saveScore(55);
    LocalStorageService.saveMultiplayerScore(40, 2, 3);

    expect(localStorage.getItem('atropelis_beta_user_name')).toBe('BETA_PILOT');
    expect(localStorage.getItem('atropelis_beta_scores')).not.toBeNull();
    expect(localStorage.getItem('atropelis_beta_mp_scores')).not.toBeNull();

    // Production keys remain untouched
    expect(localStorage.getItem('atropelis_user_name')).toBe('PROD_PILOT');
    vi.unstubAllEnvs();
    expect(LocalStorageService.getScores()[0].points).toBe(100);
    expect(LocalStorageService.getMultiplayerScores()[0].points).toBe(90);
  });

  it('returns the highest solo score via getBestSoloScore and respects beta isolation', () => {
    expect(LocalStorageService.getBestSoloScore()).toBeNull();

    LocalStorageService.saveName('ACE');
    LocalStorageService.saveScore(-10);
    expect(LocalStorageService.getBestSoloScore()).toBe(-10);

    LocalStorageService.saveScore(12);
    LocalStorageService.saveScore(88);
    LocalStorageService.saveScore(34);
    expect(LocalStorageService.getBestSoloScore()).toBe(88);

    vi.stubEnv('VITE_APP_ENV', 'beta');
    expect(LocalStorageService.getBestSoloScore()).toBeNull();
    LocalStorageService.saveScore(25);
    expect(LocalStorageService.getBestSoloScore()).toBe(25);
  });
});
