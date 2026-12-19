// Signal heads, their conflicts and the heads each stage drives (legacy CONF, CONF4 and the key lists of updateHeads).
import type { HeadKey, DrivenHead } from '../simulation/types.ts';

/**
 * Heads that conflict with each head at the existing signal (stages 1 to 3). A head turns green only when every
 * conflicting head has been red for the all-red time.
 */
export const CONF: Readonly<Partial<Record<HeadKey, readonly HeadKey[]>>> = {
  M: ['XS', 'XN', 'ML'],
  XS: ['M', 'ML'],
  XN: ['M', 'ML'],
  ML: ['M', 'XS', 'XN'],
};

/** Conflicts under the unified signal (stage 4). */
export const CONF4: Readonly<Partial<Record<HeadKey, readonly HeadKey[]>>> = {
  M: ['XN', 'TS', 'TL', 'TR', 'ML'],
  XN: ['M', 'TL', 'TR', 'ML'],
  TS: ['M', 'TL', 'ML'],
  TL: ['M', 'TS', 'XN', 'ML'],
  TR: ['M', 'XN', 'ML'],
  ML: ['M', 'XN', 'TS', 'TL', 'TR'],
};

/** Heads driven by the controller at each stage. NLA is derived (see indications.ts); TN never changes. */
export const STAGE_HEADS: readonly HeadKey[] = ['M', 'ML', 'XS', 'XN'];
export const UNIFIED_HEADS: readonly HeadKey[] = ['M', 'ML', 'XN', 'TS', 'TL', 'TR'];

/** Every head, in the order the state lists them. */
export const ALL_HEADS: readonly HeadKey[] = ['M', 'ML', 'XS', 'XN', 'TS', 'TN', 'TL', 'TR', 'NLA'];

// Stage 4, KI-85. Both arrows are driven heads. Each ring interlocks
// with the opposing through movement, including yellow and all-red.
export const DUAL_HEADS: readonly DrivenHead[] = [...UNIFIED_HEADS, 'NLA', 'TSL'];
export const DUAL_CONFLICTS: Partial<Record<DrivenHead, readonly DrivenHead[]>> = {
  M: [...CONF4.M!, 'TSL', 'NLA'],
  ML: [...CONF4.ML!, 'TSL', 'NLA'],
  TL: [...CONF4.TL!, 'TSL', 'NLA'],
  TR: [...CONF4.TR!, 'TSL', 'NLA'],
  TS: [...CONF4.TS!, 'NLA'],
  XN: [...CONF4.XN!, 'TSL'],
  TSL: ['M', 'ML', 'XN', 'TL', 'TR'],
  NLA: ['M', 'ML', 'TS', 'TL', 'TR'],
};
