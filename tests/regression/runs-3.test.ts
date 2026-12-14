// Headless study runs (legacy runOne) against the legacy baselines, shard 3 of 4.
import { describe } from 'vitest';
import { studyCases } from './support/cases.ts';

describe('study runs match the legacy engine (shard 3/4)', () => studyCases('runs.json', 2, 4));
