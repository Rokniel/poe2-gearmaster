import { Grade } from '../types/item';

/** Letter grade for a 0–100 score; every evaluator grades on these boundaries. */
export function scoreToGrade(score: number): Grade {
  if (score >= 82) return 'S';
  if (score >= 68) return 'A';
  if (score >= 52) return 'B';
  if (score >= 35) return 'C';
  return 'D';
}
