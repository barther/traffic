// The page's test and debug hook (src/main.ts), as far as the browser tests read it.
export {};

declare global {
  var sweetwater:
    | {
        sim: { version: string; S: { t: number; stage: number; veh: unknown[] } };
        app: {
          renderer: 'webgl' | 'canvas';
          scorecard: { idle: boolean; watch: unknown };
          setPaused(paused: boolean): void;
          referenceOverlay():
            | { dataset: string; layers: string[]; paints: number; drawn: Record<string, number>; stage: number }
            | null
            | undefined;
        };
      }
    | undefined;
}
