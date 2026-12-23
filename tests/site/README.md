# Acceptance suite of the geographic simulation

`npm run test:site` runs these. They are sustained runs of the engine on the reconstructed site (simulation 3.0.1,
in development) and judge it as a physical and operational model: footprints that do not overlap, no entry on red,
every movement able to run, demand accounted for, one crossing sequence in simulation time.

This is acceptance, not parity. `tests/regression` proves that 1.0.0 and 2.0.0 reproduce the legacy engine; nothing
here says anything about them. A criterion that fails is kept failing (`it.fails`, tied to its known issue): it is
never relaxed to pass, and an engineering failure of the proposed design is reported as one.

`standstill-study.test.ts` runs the hours of the redesign study in which 3.1.8 had a
stuck vehicle at the existing signal, on 3.1.9 (KI-99 to KI-104).

`dual-arrow-compliance.test.ts` replays a short Stage 4 morning audit on 3.1.8 and 3.1.9. CI runs this file separately
because `npm test` excludes the long site suite. The forced red and yellow crossings are in
`tests/unit/compliance-observer.test.ts` and run with `npm test`.
