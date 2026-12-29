import type { TimePhase } from './types';

export const PHASE_BACKGROUNDS: Record<TimePhase, string> = {
  day: 'radial-gradient(ellipse at 50% 42%, #fbe2d1 0%, #f4ccb7 62%, #e9b9a1 100%)',
  sunset: 'radial-gradient(ellipse at 50% 38%, #f8d1b8 0%, #dd9a7e 64%, #ba7669 100%)',
  night: 'radial-gradient(ellipse at 50% 40%, #232d48 0%, #161d31 64%, #0f1422 100%)',
};
