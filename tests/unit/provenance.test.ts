import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REGISTER,
  SOURCES_FILE,
  buildRegister,
  dataFiles,
  provenanceEntries,
  valueHolders,
} from '../../scripts/docs/assumptions-register.ts';

const files = dataFiles();
const registry = files.find((f) => f.file === SOURCES_FILE)!.json as {
  sources: Record<string, { kind: string }>;
  basis: Record<string, string>;
  condition: Record<string, string>;
};
const entries = provenanceEntries(files);
const kindOf = (id: string): string | undefined => registry.sources[id]?.kind;

/**
 * Engine input files in data/geometry, data/timing and data/traffic whose values record no provenance of their own.
 * Each is covered by its file-level provenance (sources, and a basis where the file states one); see
 * docs/assumptions/README.md. Adding a file here is a reviewed decision, not a way to pass the test.
 */
const FILE_LEVEL_ONLY = [
  'data/timing/best-plans.json',
  'data/timing/page-plans.json',
  'data/timing/path-a.json',
  'data/timing/study-plans.json',
  'data/traffic/gdot-truck-percentages.json',
  'data/traffic/synthetic-streams.json',
  'data/traffic/vehicle-types.json',
];

const VOLUMES_FILE = 'data/traffic/gdot-design-hour-volumes.json';
/**
 * The lines of the paths on the ground (simulation 3.0.1): each line is three lists of numbers (distance, east,
 * north) and records its provenance on the object that holds them, which the test of every geometry entry checks.
 */
const GROUND_FILE = 'data/geometry/site-ground.json';
/** The year of the concept report's existing-condition volumes; every later year in the report is a forecast. */
const EXISTING_YEAR = '2023';

/**
 * Engine input files that record their provenance per entry on objects without a `value` key, so that the values the
 * engine reads keep their shape. Each has its own completeness test below. Adding a file here is a reviewed decision.
 */
const PER_ENTRY = [VOLUMES_FILE, GROUND_FILE];

describe('source provenance of data/', () => {
  it('finds the recorded provenance', () => expect(entries.length).toBeGreaterThan(100));

  it('every basis is a term of the registry vocabulary', () => {
    const bad = entries.filter((e) => !(e.basis in registry.basis)).map((e) => `${e.file} ${e.path}: ${e.basis}`);
    expect(bad).toEqual([]);
  });

  it('every condition is a term of the registry vocabulary', () => {
    const bad = entries
      .filter((e) => e.condition !== undefined && !(e.condition in registry.condition))
      .map((e) => `${e.file} ${e.path}: ${e.condition}`);
    expect(bad).toEqual([]);
  });

  it('every cited source is in the registry', () => {
    const cited = new Set<string>();
    for (const e of entries) e.sources.forEach((s) => cited.add(s));
    for (const { file, json } of files) {
      if (file !== SOURCES_FILE && Array.isArray(json.sources)) json.sources.forEach((s) => cited.add(String(s)));
    }
    expect([...cited].filter((s) => !(s in registry.sources))).toEqual([]);
  });

  it('every data file names its sources at file level', () => {
    const missing = files
      .filter(({ file }) => file !== SOURCES_FILE)
      .filter(({ json }) => !(Array.isArray(json.sources) && json.sources.length > 0))
      .map((f) => f.file);
    expect(missing).toEqual([]);
  });

  it('every entry that states a basis also cites a source', () => {
    const bad = entries.filter((e) => e.sources.length === 0).map((e) => `${e.file} ${e.path}`);
    expect(bad).toEqual([]);
  });

  it('every value or position in data/geometry, data/timing and data/traffic records its basis and sources', () => {
    // A value is an object with a `value` key, or a numeric position `stop` or `at` (turns, switch points).
    const bad = valueHolders(files)
      .filter((v) => v.basis === undefined || v.sources.length === 0)
      .map((v) => `${v.file} ${v.path}`);
    expect(bad).toEqual([]);
  });

  it('every geometry entry records its unit, condition, basis, confidence and sources', () => {
    const bad = entries
      .filter((e) => e.file.startsWith('data/geometry/') && e.path !== '(whole file)')
      .filter((e) => !e.unit || !e.condition || !e.confidence || e.sources.length === 0)
      .map((e) => `${e.file} ${e.path}`);
    expect(bad).toEqual([]);
  });

  it('records each Path A dimension, coordinate pair and lane line individually', () => {
    for (const file of [
      'data/geometry/path-a.json',
      'data/geometry/path-a-storage.json',
      'data/geometry/path-a-equipment.json',
      'data/geometry/temple-stagger.json',
    ]) {
      const data = files.find((f) => f.file === file)!.json;
      const recorded = entries.filter((e) => e.file === file && e.path !== '(whole file)');
      const check = (v: unknown, path: string) => {
        if (typeof v === 'string') return;
        const entry = recorded.find((e) => e.path === path);
        if (entry) {
          const ratio =
            (file.endsWith('path-a-equipment.json') || file.endsWith('temple-stagger.json')) &&
            (path.startsWith('headAt.') || ['poleScale', 'braceAt', 'collars'].includes(path));
          expect(entry).toMatchObject({ unit: ratio ? 'ratio' : 'm', condition: 'proposed', confidence: 'low' });
          expect(entry.sources).toContain('site-model-assumption');
          if (!path.startsWith('lines.')) expect(entry.value).toBeDefined();
          return;
        }
        // Bare numbers or arrays would bypass the generic value-holder checks.
        expect(v, path).toBeTypeOf('object');
        expect(Array.isArray(v), path).toBe(false);
        for (const [key, child] of Object.entries(v as Record<string, unknown>))
          check(child, path ? path + '.' + key : key);
      };
      for (const [key, value] of Object.entries(data)) if (key !== 'sources') check(value, key);
    }
  });

  it('every line of the ground file, and its flare file, records its provenance', () => {
    const ground = files.find((f) => f.file === GROUND_FILE)!.json as { lines: Record<string, unknown> };
    const recorded = entries.filter((e) => e.file === GROUND_FILE).map((e) => e.path);
    expect(recorded).toEqual(
      expect.arrayContaining([...Object.keys(ground.lines).map((k) => `lines.${k}`), 'flareFile']),
    );
  });

  it('every controller default records its confidence', () => {
    const bad = entries
      .filter((e) => e.file === 'data/timing/controller-defaults.json' && !e.confidence)
      .map((e) => e.path);
    expect(bad).toEqual([]);
  });

  it('every demand-mix value records its unit where it has one: none for a draw threshold, seconds otherwise', () => {
    // A key ending in Below or Above is a threshold for a uniform draw in [0, 1), so it is a pure number strictly
    // between 0 and 1; every other number in the file (the headway rule) is a time in seconds.
    const bad = entries
      .filter((e) => e.file === 'data/traffic/demand-mix.json' && e.path !== '(whole file)')
      .filter((e) =>
        /(Below|Above)$/.test(e.path)
          ? e.unit !== undefined || !(typeof e.value === 'number' && e.value > 0 && e.value < 1)
          : typeof e.value === 'number' && e.unit !== 's',
      )
      .map((e) => `${e.path}: ${JSON.stringify(e.value)} ${e.unit ?? '(no unit)'}`);
    expect(bad).toEqual([]);
  });

  it('every design-hour profile records its unit, condition, basis, confidence and sources', () => {
    // The provenance sits beside the volumes (profileProvenance), not inside them, so the engine reads the same
    // profiles. The 2023 hours describe the existing condition; every later year is a forecast.
    const volumes = files.find((f) => f.file === VOLUMES_FILE)!.json as {
      profiles: Record<string, number[]>;
      profileProvenance?: Record<string, unknown>;
    };
    expect(Object.keys(volumes.profileProvenance ?? {})).toEqual(Object.keys(volumes.profiles));
    const bad = Object.keys(volumes.profiles)
      .map((id) => ({ id, e: entries.find((x) => x.file === VOLUMES_FILE && x.path === `profileProvenance.${id}`) }))
      .filter(
        ({ id, e }) =>
          !e ||
          e.unit !== 'veh/h' ||
          !e.confidence ||
          e.sources.length === 0 ||
          e.condition !== (id.startsWith(EXISTING_YEAR) ? 'existing' : 'forecast'),
      )
      .map(({ id, e }) => `${id}: ${e ? `${e.unit} ${e.condition} ${e.basis} ${e.confidence}` : 'no provenance'}`);
    expect(bad).toEqual([]);
  });

  it('only the listed engine input files rely on file-level provenance alone', () => {
    const recorded = new Set([...valueHolders(files).map((v) => v.file), ...PER_ENTRY]);
    const fileLevelOnly = files
      .map((f) => f.file)
      .filter((f) => /^data\/(geometry|timing|traffic)\//.test(f) && !recorded.has(f));
    expect(fileLevelOnly).toEqual(FILE_LEVEL_ONLY);
  });

  it('nothing claims to be a field measurement', () => {
    // "measured" in this repository means read from a document or drawing; the registry says so.
    expect(registry.basis.measured).toMatch(/document or drawing/);
  });

  it('a measured value is read from an agency document, drawing or survey product, not from a report of a person or of the model', () => {
    // An agency document or drawing, or an agency survey product read at its stated resolution (orthoimagery, lidar).
    const isDocument = (s: string): boolean =>
      ['agency-document', 'agency-drawing', 'agency-imagery', 'agency-survey-data'].includes(kindOf(s) ?? '');
    const isReport = (s: string): boolean =>
      ['personal-report', 'model-output', 'model-report'].includes(kindOf(s) ?? '');
    const bad = entries
      .filter((e) => e.basis === 'measured')
      .filter((e) => !e.sources.some(isDocument) || e.sources.some(isReport))
      .map((e) => `${e.file} ${e.path}: ${e.sources.join(', ')}`);
    expect(bad).toEqual([]);
  });

  it("a value that only a person reported has basis 'reported'", () => {
    const bad = entries
      .filter((e) => e.sources.length > 0 && e.sources.every((s) => kindOf(s) === 'personal-report'))
      .filter((e) => e.basis !== 'reported')
      .map((e) => `${e.file} ${e.path}: ${e.basis}`);
    expect(bad).toEqual([]);
  });

  it("a value taken from model output or a model report has basis 'model-output'", () => {
    const bad = entries
      .filter((e) => e.sources.some((s) => ['model-output', 'model-report'].includes(kindOf(s) ?? '')))
      .filter((e) => e.basis !== 'model-output')
      .map((e) => `${e.file} ${e.path}: ${e.basis}`);
    expect(bad).toEqual([]);
  });

  it('the register describes an entry by its note or method where it has no description', () => {
    const [entry] = provenanceEntries([
      {
        file: 'data/site/x.json',
        json: { a: { basis: 'derived', note: 'what it is', method: 'how' }, b: { basis: 'derived', method: 'how' } },
      },
    ]);
    expect(entry.description).toBe('what it is');
    expect(
      provenanceEntries([{ file: 'data/site/x.json', json: { b: { basis: 'derived', method: 'how' } } }])[0]
        .description,
    ).toBe('how');
    for (const e of entries)
      if (e.file.startsWith('data/site/') && e.path !== '(whole file)')
        expect(e.description, `${e.file} ${e.path}`).toBeTruthy();
  });

  it('names data files with forward slashes on every platform', () => {
    for (const f of files) expect(f.file, f.file).toMatch(/^data\/[^\\]+$/);
  });

  it('docs/assumptions/register.md is current (node scripts/docs/assumptions-register.ts)', () => {
    expect(readFileSync(REGISTER, 'utf8')).toBe(buildRegister(files));
  });
});
