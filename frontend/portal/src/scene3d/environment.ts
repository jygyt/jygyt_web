import type { TimePhase, WeatherKind } from './types';

export const PHASE_BACKGROUNDS: Record<TimePhase, string> = {
  day: 'radial-gradient(ellipse at 12% 79%, #ffe1bf 0%, transparent 23%), linear-gradient(170deg, #f9cbb1 0%, #f7d2c4 65%, #f8ccb6 95%)',
  sunset: 'radial-gradient(ellipse at 50% 38%, #f8d1b8 0%, #dd9a7e 64%, #ba7669 100%)',
  night: 'radial-gradient(ellipse at 50% 40%, #232d48 0%, #161d31 64%, #0f1422 100%)',
};

export const WEATHER_SKIES: Record<Exclude<WeatherKind, 'clear'>, Record<TimePhase, string>> = {
  rain: {
    day: 'radial-gradient(ellipse at 28% 75%, #e5dfce, #aac0c5 59%, #819ba9)',
    sunset: 'radial-gradient(ellipse at 22% 80%, #e0ac8a, #a8979b 56%, #626c84)',
    night: 'radial-gradient(ellipse at 48% 64%, #354757, #152436 68%, #07111f)',
  },
  snow: {
    day: 'radial-gradient(ellipse at 30% 83%, #fff6ea, #d5e4ee 58%, #98b6cc)',
    sunset: 'radial-gradient(ellipse at 30% 83%, #f9d7c1, #cec9db 52%, #8a95b4)',
    night: 'radial-gradient(ellipse at 40% 70%, #4c617c, #1c304c 62%, #101c34)',
  },
};
