// Headless study runs (legacy runOne) against the legacy baselines, shard 2 of 4.
import { describe } from 'vitest';
import { studyCases } from './support/cases.ts';

describe('study runs match the legacy engine (shard 2/4)', () => studyCases('runs.json', 1, 4));
