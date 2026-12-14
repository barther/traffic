// Replicated sets (legacy runSet: seeds, aggregation, confidence intervals) against the legacy baselines.
import { describe } from 'vitest';
import { studyCases } from './support/cases.ts';

describe('replicated sets match the legacy study script', () => studyCases('sets.json'));
