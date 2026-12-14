// Headless study runs (legacy runOne) against the legacy baselines, shard 1 of 4.
import { describe } from 'vitest';
import { studyCases } from './support/cases.ts';

describe('study runs match the legacy engine (shard 1/4)', () => studyCases('runs.json', 0, 4));
