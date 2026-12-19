import { describe, it, expect } from 'vitest';
import {
  buildSoloRunSummary,
  calculateRunGrade,
  createEmptySoloRunStats,
  isNewPersonalBest,
  selectRunTitle,
} from '../SoloRunStats';

describe('SoloRunStats', () => {
  it('calculates run grades across all score thresholds', () => {
    expect(calculateRunGrade(150)).toBe('S');
    expect(calculateRunGrade(120)).toBe('S');
    expect(calculateRunGrade(119)).toBe('A');
    expect(calculateRunGrade(80)).toBe('A');
    expect(calculateRunGrade(79)).toBe('B');
    expect(calculateRunGrade(45)).toBe('B');
    expect(calculateRunGrade(44)).toBe('C');
    expect(calculateRunGrade(20)).toBe('C');
    expect(calculateRunGrade(19)).toBe('D');
    expect(calculateRunGrade(0)).toBe('D');
    expect(calculateRunGrade(-10)).toBe('D');
  });

  it('determines new personal best accurately', () => {
    expect(isNewPersonalBest(1, null)).toBe(true);
    expect(isNewPersonalBest(0, null)).toBe(false);
    expect(isNewPersonalBest(-5, null)).toBe(false);
    expect(isNewPersonalBest(51, 50)).toBe(true);
    expect(isNewPersonalBest(50, 50)).toBe(false);
    expect(isNewPersonalBest(40, 50)).toBe(false);
  });

  it('selects humorous titles following the exact priority order', () => {
    const base = createEmptySoloRunStats();

    expect(selectRunTitle(200, { ...base, cars: 4, maxCombo: 10 }).title).toBe('ACIONOU O SEGURO');
    expect(selectRunTitle(35, { ...base, cars: 0, maxCombo: 8 }).title).toBe('SEM ARRANHÕES');
    expect(selectRunTitle(34, { ...base, cars: 1, maxCombo: 5 }).title).toBe('DIREÇÃO CRIATIVA');
    expect(selectRunTitle(30, { ...base, cars: 1, motorcycles: 4 }).title).toBe('CAÇADOR DE MOTOS');
    expect(selectRunTitle(30, { ...base, cars: 1, bikes: 5 }).title).toBe('TERROR DA CICLOVIA');
    expect(selectRunTitle(30, { ...base, cars: 1, persons: 10 }).title).toBe('DONO DA CALÇADA');
    expect(selectRunTitle(0, { ...base, cars: 1 }).title).toBe('MOTORISTA DE DOMINGO');
    expect(selectRunTitle(-5, { ...base, cars: 1 }).title).toBe('MOTORISTA DE DOMINGO');
    expect(selectRunTitle(15, { ...base, cars: 1 }).title).toBe('PILOTO DE FUGA');
  });

  it('builds a complete SoloRunSummary snapshot', () => {
    const stats = {
      persons: 3,
      bikes: 2,
      motorcycles: 4,
      cars: 0,
      maxCombo: 6,
      turboStart: true,
    };
    const summary = buildSoloRunSummary(92, 80, stats);

    expect(summary.score).toBe(92);
    expect(summary.previousBest).toBe(80);
    expect(summary.isNewRecord).toBe(true);
    expect(summary.grade).toBe('A');
    expect(summary.title).toBe('SEM ARRANHÕES');
    expect(summary.stats).toEqual(stats);
    expect(summary.stats).not.toBe(stats);
  });
});
