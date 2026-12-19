// Plain-language explanation of what the signal is doing and why (legacy reason), shown in the status bar.
import type { Sim } from '../simulation/types.ts';

export type StatusTone = 'bad' | 'warn' | 'ok' | 'idle';

export function reason(sim: Sim): { tone: StatusTone; text: string } {
  const S = sim.S;
  const H = S.heads;
  const c = S.calls || {};
  let i: number;
  let waiting = false;
  if (S.halt) return { tone: 'bad', text: S.halt };
  if (S.zoneHold)
    return {
      tone: 'bad',
      text:
        'A vehicle is standing ' +
        S.zoneHold.where +
        '. Sweetwater and Temple are locked out until the zone is empty. US 78 runs only while that vehicle stays clear of it.',
    };
  if (S.pre)
    return {
      tone: 'warn',
      text:
        S.pre.phase === 'hold'
          ? 'Railroad preemption. Sweetwater is held red while the crossing is occupied. US 78 keeps running.'
          : 'Railroad preemption. Giving southbound a short green to clear the track area before the gates come down.',
    };
  for (i = 0; i < S.veh.length; i++) {
    const v = S.veh[i];
    if (((v.path === 'SB' && !v.done) || v.path === 'TL') && v.v < 0.05 && v.stopped > 1) waiting = true;
  }
  if (S.highway) {
    const direction = S.highway.through === 'WB0' ? 'Westbound' : 'Eastbound';
    return {
      tone: 'idle',
      text:
        S.highway.ball.s === 'G'
          ? direction + ' US 78 through traffic has green. The opposing left is red.'
          : 'US 78 is clearing the opposing turn before releasing through traffic.',
    };
  }
  if (H.ML.s === 'G') return { tone: 'idle', text: 'US 78 left turns have their green arrow.' };
  if (S.stage === 4) {
    if (S.st4 === 'SW')
      return {
        tone: 'ok',
        text: 'Sweetwater has the whole intersection. One green carries traffic past Temple, over the tracks and through US 78.',
      };
    if (S.st4 === 'TEMPLE')
      return {
        tone: 'ok',
        text: 'Temple Street has the intersection. Left turns run through to US 78 without stopping.',
      };
    if (S.st4 === 'CLR')
      return {
        tone: 'idle',
        text: 'All red. Nothing else is released until the zone between Temple and US 78 is empty.',
      };
    if (waiting && S.flags.blocked)
      return {
        tone: 'warn',
        text: 'Southbound green withheld north of Temple. The exit detector reports no receiving space past US 78.',
      };
  } else {
    if (H.XS.s === 'G')
      return { tone: 'ok', text: 'Southbound green.' + (c.fb ? ' Fallback recall is serving the approach.' : '') };
    if (S.ph === 'SW') return { tone: 'ok', text: 'Request accepted. Changing to southbound green.' };
  }
  if (!waiting)
    return {
      tone: 'idle',
      text:
        S.stage === 2
          ? 'No southbound vehicle waiting. Recall serves the approach every cycle anyway.'
          : 'No southbound demand. US 78 rests in green.',
    };
  if (S.callSB) return { tone: 'ok', text: 'Request registered. Waiting out the US 78 minimum green.' };
  return {
    tone: 'bad',
    text: 'No request registered. The waiting vehicle is north of the loops, so the controller sees an empty approach.',
  };
}
