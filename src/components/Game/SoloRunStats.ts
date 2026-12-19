export type RunGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface SoloRunStats {
  persons: number;
  bikes: number;
  motorcycles: number;
  cars: number;
  maxCombo: number;
  turboStart: boolean;
}

export interface SoloRunSummary {
  score: number;
  previousBest: number | null;
  isNewRecord: boolean;
  grade: RunGrade;
  title: string;
  titleSubtitle: string;
  stats: SoloRunStats;
}

export function createEmptySoloRunStats(): SoloRunStats {
  return {
    persons: 0,
    bikes: 0,
    motorcycles: 0,
    cars: 0,
    maxCombo: 0,
    turboStart: false,
  };
}

export function calculateRunGrade(score: number): RunGrade {
  if (score >= 120) return 'S';
  if (score >= 80) return 'A';
  if (score >= 45) return 'B';
  if (score >= 20) return 'C';
  return 'D';
}

export function isNewPersonalBest(score: number, previousBest: number | null): boolean {
  return previousBest === null ? score > 0 : score > previousBest;
}

export function selectRunTitle(score: number, stats: SoloRunStats): { title: string; subtitle: string } {
  if (stats.cars >= 4) {
    return { title: 'ACIONOU O SEGURO', subtitle: 'A franquia não vai cobrir essa corrida!' };
  }
  if (stats.cars === 0 && score >= 35) {
    return { title: 'SEM ARRANHÕES', subtitle: 'Nem um risco na lataria — direção cirúrgica!' };
  }
  if (stats.maxCombo >= 5) {
    return { title: 'DIREÇÃO CRIATIVA', subtitle: 'Combo imparável nas ruas da cidade!' };
  }
  if (stats.motorcycles >= 4) {
    return { title: 'CAÇADOR DE MOTOS', subtitle: 'Nenhuma superbike escapou do para-choque!' };
  }
  if (stats.bikes >= 5) {
    return { title: 'TERROR DA CICLOVIA', subtitle: 'Os ciclistas pedem passagem!' };
  }
  if (stats.persons >= 10) {
    return { title: 'DONO DA CALÇADA', subtitle: 'Passando o rodo no centro!' };
  }
  if (score <= 0) {
    return { title: 'MOTORISTA DE DOMINGO', subtitle: 'Pelo menos o seguro continua barato.' };
  }
  return { title: 'PILOTO DE FUGA', subtitle: 'Aquecendo os pneus no asfalto!' };
}

export function buildSoloRunSummary(
  score: number,
  previousBest: number | null,
  stats: SoloRunStats
): SoloRunSummary {
  const { title, subtitle } = selectRunTitle(score, stats);
  return {
    score,
    previousBest,
    isNewRecord: isNewPersonalBest(score, previousBest),
    grade: calculateRunGrade(score),
    title,
    titleSubtitle: subtitle,
    stats: { ...stats },
  };
}
