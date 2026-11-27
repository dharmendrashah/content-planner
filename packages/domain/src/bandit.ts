import type { Platform } from "./platform";
import type { Rng } from "./rng";

export interface Arm {
  readonly platform: Platform;
  readonly format: string;
}

export interface ArmStats {
  readonly arm: Arm;
  readonly pulls: number;
  readonly totalReward: number;
}

export interface ChooseOptions {
  readonly healthy: ReadonlySet<Platform>;
  readonly explorationFloor?: number;
}

const normal = (rng: Rng): number => {
  const u = Math.max(rng(), Number.MIN_VALUE);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const sampleGamma = (shape: number, rng: Rng): number => {
  if (shape < 1) return sampleGamma(shape + 1, rng) * Math.pow(Math.max(rng(), Number.MIN_VALUE), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (Math.log(Math.max(u, Number.MIN_VALUE)) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
};

export const sampleBeta = (alpha: number, beta: number, rng: Rng): number => {
  const x = sampleGamma(alpha, rng);
  const y = sampleGamma(beta, rng);
  return x / (x + y);
};

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export const chooseArm = (stats: readonly ArmStats[], rng: Rng, options: ChooseOptions): Arm | null => {
  const eligible = stats.filter((s) => options.healthy.has(s.arm.platform));
  if (eligible.length === 0) return null;

  const untried = eligible.filter((s) => s.pulls === 0);
  if (untried.length > 0) return untried[Math.floor(rng() * untried.length)]?.arm ?? null;

  const floor = options.explorationFloor ?? 0.2;
  if (rng() < floor) return eligible[Math.floor(rng() * eligible.length)]?.arm ?? null;

  let best: Arm | null = null;
  let bestSample = -1;
  for (const s of eligible) {
    const reward = clamp01(s.totalReward / s.pulls) * s.pulls;
    const sample = sampleBeta(1 + reward, 1 + (s.pulls - reward), rng);
    if (sample > bestSample) {
      bestSample = sample;
      best = s.arm;
    }
  }
  return best;
};
