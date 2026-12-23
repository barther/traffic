// Reproduce the false red-light reports from the December 2026 repository review.
// The audit observes the 120 s warm-up as well as the next three minutes.
import { expect, it } from 'vitest';
import { audit } from '../../scripts/site/compliance-audit.ts';

it.each(['3.1.8', '3.1.9'] as const)(
  'Stage 4 Sweetwater lefts use their own arrows in the 2023 AM audit on %s',
  (version) => {
    const { summary, observer } = audit({
      version,
      stage: 4,
      profile: '2023AM',
      seed: 20261212,
      minutes: 3,
      trains: 0,
    });
    expect(summary.halt).toBeNull();
    expect(summary.unauthorizedRecords).toEqual([]);
    expect(summary.inconsistencies).toEqual({});
    for (const [movement, line, head, face] of [
      ['NB:NL', 'TURN.NL.stop', 'NLA', 'NLA'],
      ['SB:SL', 'tLine', 'TSL', 'SBL'],
    ] as const) {
      const turns = observer.records.filter((r) => r.movement === movement && r.line === line);
      expect(turns.length, movement).toBeGreaterThan(0);
      for (const turn of turns)
        expect(turn).toMatchObject({
          head,
          face,
          headState: 'G',
          displayed: 'G',
          permission: 'protected',
          cls: 'protected',
        });
    }
  },
  120_000,
);
