export type Rating = 'rough' | 'mostly' | 'clean';

export interface Attempt {
  clean: boolean;
  correct: number;
  total: number;
  tempoBpm: number | null;
  rating: Rating | null;
}

/**
 * Practice attempts by exercise id, for as long as the app is open. Lives outside
 * the Practice screen so that visiting Recordings doesn't reset it. (Saving it
 * between sessions is milestone 4.)
 */
export const attempts: Record<string, Attempt[]> = $state({});
