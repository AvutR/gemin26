import { z } from 'zod';

export const outlets = ['Sri Murugan Stores', 'Gupta Kirana', 'Lakshmi Mini Mart', 'Patel General Store'] as const;
export const products = ['Lime Soda 250 ml', 'Orange Drink 500 ml', 'Cola 250 ml', 'Mango Drink 500 ml'] as const;
export const followUps = ['Today', 'Tomorrow', 'In two days'] as const;

export const visitSchema = z.object({
  outlet: z.enum(outlets),
  product: z.enum(products),
  units: z.coerce.number().int().min(1).max(1000),
  followUp: z.enum(followUps),
});
export type Visit = z.infer<typeof visitSchema>;
export type Draft = Record<keyof Visit, string>;
export const emptyDraft: Draft = { outlet: '', product: '', units: '', followUp: '' };
export const fields = Object.keys(emptyDraft) as (keyof Visit)[];
export const toDraft = (visit: Partial<Visit>): Draft => ({
  outlet: visit.outlet ?? '',
  product: visit.product ?? '',
  units: visit.units === undefined ? '' : String(visit.units),
  followUp: visit.followUp ?? '',
});

export const scenarios = {
  tanglish: {
    label: 'Tanglish · Chennai route',
    expected: { outlet: outlets[0], product: products[0], units: 24, followUp: followUps[1] },
  },
  hinglish: {
    label: 'Hinglish · Delhi route',
    expected: { outlet: outlets[1], product: products[1], units: 12, followUp: followUps[2] },
  },
} satisfies Record<string, { label: string; expected: Visit }>;
export const scenarioSchema = z.enum(['tanglish', 'hinglish']);
export type Scenario = z.infer<typeof scenarioSchema>;
export const sourceSchema = z.enum(['manual', 'vertex', 'rehearsal', 'fallback']);
export type Source = z.infer<typeof sourceSchema>;
export const submissionSchema = z.object({
  id: z.uuid(),
  pair: z.uuid().nullable(),
  scenario: scenarioSchema.nullable(),
  source: sourceSchema,
  elapsedMs: z.number().int().min(0).max(3_600_000),
  edits: z.number().int().min(0).max(fields.length).nullable(),
  extractionMs: z.number().int().min(0).max(3_600_000).nullable(),
  visit: visitSchema,
}).refine(value => Boolean(value.pair) === Boolean(value.scenario), 'Pilot attempts require a scenario and pair ID.');
export type Submission = z.infer<typeof submissionSchema>;
export type Entry = Submission & { savedAt: string; followUpOn: string; correct: number | null };

const routeDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function followUpDate(savedAt: string, window: Visit['followUp']) {
  const day = routeDay.formatToParts(new Date(savedAt));
  const [year, month, date] = ['year', 'month', 'day'].map(part => Number(day.find(value => value.type === part)?.value));
  return new Date(Date.UTC(year, month - 1, date + followUps.indexOf(window))).toISOString().slice(0, 10);
}

export function score(visit: Visit, scenario: Scenario | null) {
  return scenario ? fields.filter(field => visit[field] === scenarios[scenario].expected[field]).length : null;
}

export function pairedResults(entries: Entry[]) {
  const pairs = new Map<string, { manual?: Entry; voice?: Entry }>();
  for (const entry of entries) {
    if (!entry.pair || !entry.scenario || entry.correct !== fields.length) continue;
    const pair = pairs.get(entry.pair) ?? {};
    if (entry.source === 'manual') pair.manual ??= entry;
    if (entry.source === 'vertex') pair.voice ??= entry;
    pairs.set(entry.pair, pair);
  }
  return Array.from(pairs.values()).flatMap(({ manual, voice }) =>
    manual && voice && manual.scenario === voice.scenario && manual.elapsedMs > 0
      ? [{ savedMs: manual.elapsedMs - voice.elapsedMs, percent: 100 * (manual.elapsedMs - voice.elapsedMs) / manual.elapsedMs }]
      : []);
}

export function median(values: number[]) {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  if (!ordered.length) return null;
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}
