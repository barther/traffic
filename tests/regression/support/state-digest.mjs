// Canonical, engine-agnostic serialization of simulation state, used to compare the migrated engine with the
// frozen legacy engine at full numerical precision.
//
// Numbers are written with String(n), which is the shortest text that round-trips to the same IEEE-754 double, so two
// states serialize identically only if every number is bit-identical (the sign of zero is kept as well).
// Object keys are sorted, so the order in which properties were created does not matter. Vehicles referenced from
// anywhere other than S.veh are written as {"$veh": id} so that the shared object graph has a single canonical form.
// Functions (scheduled test steps) are written as "[fn]": only their schedule time is compared.
//
// Plain JavaScript with no Node or DOM dependency, so the same code runs in Node, in Vitest and in a browser page.

function num(n) {
  if (Object.is(n, -0)) return '-0';
  return String(n);
}

function isVehicle(o) {
  return (
    o !== null &&
    typeof o === 'object' &&
    typeof o.id === 'number' &&
    typeof o.path === 'string' &&
    o.T &&
    typeof o.T === 'object'
  );
}

function ser(v, top) {
  if (v === null) return 'null';
  const t = typeof v;
  if (t === 'number') return num(v);
  if (t === 'string') return JSON.stringify(v);
  if (t === 'boolean') return v ? 'true' : 'false';
  if (t === 'function') return '"[fn]"';
  if (t === 'undefined') return 'undefined';
  if (Array.isArray(v)) {
    let s = '[';
    for (let i = 0; i < v.length; i++) s += (i ? ',' : '') + ser(v[i], false);
    return s + ']';
  }
  if (!top && isVehicle(v)) return '{"$veh":' + v.id + '}';
  const keys = Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort();
  let s = '{';
  for (let i = 0; i < keys.length; i++) s += (i ? ',' : '') + JSON.stringify(keys[i]) + ':' + ser(v[keys[i]], false);
  return s + '}';
}

/** Full canonical state: every field of S, vehicles in S.veh written in full. */
export function canonicalState(S) {
  const keys = Object.keys(S)
    .filter((k) => S[k] !== undefined)
    .sort();
  let s = '{';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    let body;
    if (k === 'veh') body = '[' + S.veh.map((v) => ser(v, true)).join(',') + ']';
    else body = ser(S[k], false);
    s += (i ? ',' : '') + JSON.stringify(k) + ':' + body;
  }
  return s + '}';
}

/** Observable state only: what a viewer or the study measures. Robust to renaming of internal bookkeeping fields. */
export function observableState(S) {
  const heads = {};
  for (const k of Object.keys(S.heads).sort()) heads[k] = [S.heads[k].s, S.heads[k].since];
  const veh = S.veh.map((v) => [v.id, v.path, v.type, v.x, v.v, v.turn || '', v.out ? 1 : 0]);
  return ser(
    {
      t: S.t,
      stage: S.stage,
      ph: S.ph,
      st4: S.st4,
      pre: S.pre ? S.pre.phase : null,
      halt: S.halt || null,
      heads,
      counters: S.counters,
      calls: S.calls,
      pend: S.pend.length,
      veh,
    },
    true,
  );
}

// cyrb53 (public domain, bryc), run twice with different seeds: a fast 106-bit fingerprint with no platform dependency.
function cyrb53(str, seed) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function fingerprint(str) {
  return cyrb53(str, 0) + cyrb53(str, 0x9e3779b9);
}
