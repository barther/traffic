// The scorecard's background browser Web Worker (not a Cloudflare Worker). For each request it runs one acceptance
// test to completion in a fresh engine with default timing (runOne), of the page's behaviour version, and replies with the result, so the page's map
// keeps moving while the scorecard fills in. It replaces the legacy page's Blob worker, which evaluated the page's
// core source text; nothing is evaluated from strings here.
import { runOne } from '../simulation/matrix.ts';
import type { ScoreRequest, ScoreResponse } from './protocol.ts';

self.onmessage = (e: MessageEvent<ScoreRequest>) => {
  const d = e.data;
  const reply: ScoreResponse = { g: d.g, stage: d.stage, id: d.id, res: runOne(d.stage, d.id, d.recall, d.version) };
  self.postMessage(reply);
};
