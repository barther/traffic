// The scorecard's background browser Web Worker (not a Cloudflare Worker). For each request it runs one acceptance
// test to completion in a fresh engine with default timing (runOne), of the page's behaviour version, and replies with the result, so the page's map
// keeps moving while the scorecard fills in. It replaces the legacy page's Blob worker, which evaluated the page's
// core source text; nothing is evaluated from strings here.
import type { ScoreRequest } from './protocol.ts';
import { scoreReply } from './score.ts';

self.onmessage = (e: MessageEvent<ScoreRequest>) => {
  self.postMessage(scoreReply(e.data));
};
