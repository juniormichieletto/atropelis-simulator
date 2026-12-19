import { getStoragePrefix } from '../config/appEnv';

export interface ScoreEntry {
  date: string;
  name: string;
  points: number;
}

export interface MultiplayerScoreEntry {
  date: string;
  name: string;
  points: number;
  rank: number;
  playersCount: number;
}

const getNameKey = () => `${getStoragePrefix()}user_name`;
const getScoresKey = () => `${getStoragePrefix()}scores`;
const getMpScoresKey = () => `${getStoragePrefix()}mp_scores`;

export const LocalStorageService = {
  saveName(name: string): void {
    localStorage.setItem(getNameKey(), name);
  },

  getName(): string | null {
    return localStorage.getItem(getNameKey());
  },

  saveScore(points: number): void {
    const name = this.getName() || 'Unknown';
    const scores = this.getScores();
    const newEntry: ScoreEntry = {
      date: new Date().toLocaleDateString(),
      name,
      points,
    };
    scores.push(newEntry);
    // Sort scores by points descending
    scores.sort((a, b) => b.points - a.points);
    // Keep top 100
    const topScores = scores.slice(0, 100);
    localStorage.setItem(getScoresKey(), JSON.stringify(topScores));
  },

  getScores(): ScoreEntry[] {
    const scoresJson = localStorage.getItem(getScoresKey());
    if (!scoresJson) return [];
    try {
      return JSON.parse(scoresJson);
    } catch (e) {
      console.error('Failed to parse scores from LocalStorage', e);
      return [];
    }
  },

  clearScores(): void {
    localStorage.removeItem(getScoresKey());
  },

  getBestSoloScore(): number | null {
    const scores = this.getScores();
    if (scores.length === 0) return null;
    return scores.reduce((best, entry) => Math.max(best, entry.points), -Infinity);
  },

  saveMultiplayerScore(points: number, rank: number = 1, playersCount: number = 1): void {
    const name = this.getName() || 'Unknown';
    const scores = this.getMultiplayerScores();
    const newEntry: MultiplayerScoreEntry = {
      date: new Date().toLocaleDateString(),
      name,
      points,
      rank,
      playersCount,
    };
    scores.push(newEntry);
    scores.sort((a, b) => b.points - a.points);
    const topScores = scores.slice(0, 100);
    localStorage.setItem(getMpScoresKey(), JSON.stringify(topScores));
  },

  getMultiplayerScores(): MultiplayerScoreEntry[] {
    const scoresJson = localStorage.getItem(getMpScoresKey());
    if (!scoresJson) return [];
    try {
      return JSON.parse(scoresJson);
    } catch (e) {
      console.error('Failed to parse multiplayer scores from LocalStorage', e);
      return [];
    }
  },

  clearMultiplayerScores(): void {
    localStorage.removeItem(getMpScoresKey());
  },
};
