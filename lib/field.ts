import { z } from 'zod';

export const outlets = ['Sri Murugan Stores', 'Gupta Kirana', 'Lakshmi Mini Mart', 'Patel General Store'] as const;
export const products = ['Lime Soda 250 ml', 'Orange Drink 500 ml', 'Cola 250 ml', 'Mango Drink 500 ml'] as const;
export const followUps = ['Today', 'Tomorrow', 'In two days'] as const;

export const catalogLabel = z.string().trim().min(1).max(120);

const relativeFollowUp = z.enum(followUps);
export const followUpSchema = z.union([relativeFollowUp, z.iso.date()]);

export const visitSchema = z.object({
  outlet: catalogLabel,
  product: catalogLabel,
  units: z.coerce.number().int().min(1).max(1000),
  followUp: followUpSchema,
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
export const sourceSchema = z.enum(['manual', 'vertex', 'rehearsal', 'fallback', 'import']);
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
}).refine(value => Boolean(value.pair) === Boolean(value.scenario), 'Pilot attempts require a scenario and pair ID.')
  .refine(value => !value.scenario || value.source !== 'import', 'Imported stockouts are operational records.')
  .refine(value => !value.scenario || relativeFollowUp.safeParse(value.visit.followUp).success, 'Pilot attempts use the fixed follow-up options.');
export type Submission = z.infer<typeof submissionSchema>;
export const closeSchema = z.object({
  action: z.literal('replenished'),
  entryId: z.uuid(),
  source: z.enum(['manual', 'vertex']),
});
export type CloseAction = z.infer<typeof closeSchema>;
export type Outcome = CloseAction & { id: string; savedAt: string };
export type Entry = Submission & { savedAt: string; followUpOn: string; correct: number | null; outcome?: Outcome };

const routeDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function followUpDate(savedAt: string, window: Visit['followUp']) {
  const offset = followUps.findIndex(option => option === window);
  if (offset === -1) return window;
  const day = routeDay.formatToParts(new Date(savedAt));
  const [year, month, date] = ['year', 'month', 'day'].map(part => Number(day.find(value => value.type === part)?.value));
  return new Date(Date.UTC(year, month - 1, date + offset)).toISOString().slice(0, 10);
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

export function replenishmentScorecard(entries: Entry[], now: string) {
  const today = followUpDate(now, 'Today');
  const start = new Date(Date.parse(today) - 14 * 86_400_000).toISOString().slice(0, 10);
  const due = entries.filter(entry => !entry.scenario && entry.followUpOn >= start && entry.followUpOn < today);
  const turnarounds: number[] = [];
  let onTime = 0;
  for (const entry of due) {
    if (!entry.outcome) continue;
    if (followUpDate(entry.outcome.savedAt, 'Today') <= entry.followUpOn) onTime++;
    turnarounds.push(Date.parse(entry.outcome.savedAt) - Date.parse(entry.savedAt));
  }
  return { due: due.length, onTime, medianTurnaroundMs: median(turnarounds) };
}

export function confirmedFullDelivery(
  draft: { explicitlyComplete: boolean; conflictingDetails: boolean; deliveredUnits: number | null },
  requestedUnits: number,
) {
  return draft.explicitlyComplete && !draft.conflictingDetails &&
    (draft.deliveredUnits === null || draft.deliveredUnits >= requestedUnits);
}

export function matchesStockout(visit: Pick<Visit, 'outlet' | 'product'>, query: string) {
  const text = `${visit.outlet} ${visit.product}`.normalize('NFC').toLocaleLowerCase('en-IN');
  return query.normalize('NFC').trim().toLocaleLowerCase('en-IN').split(/\s+/).every(word => text.includes(word));
}

export function voiceQueueContext(entries: Entry[], now: string) {
  const today = followUpDate(now, 'Today');
  const work = entries.filter(entry => !entry.scenario);
  const open = work.filter(entry => !entry.outcome);
  const due = open.filter(entry => entry.followUpOn <= today);
  const priorities = due.sort((a, b) => a.followUpOn.localeCompare(b.followUpOn) ||
    b.visit.units - a.visit.units || a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id))
    .slice(0, 5)
    .map((entry, index) => ({
      reference: `Q${index + 1}`, outlet: entry.visit.outlet, product: entry.visit.product,
      units: entry.visit.units, followUpOn: entry.followUpOn,
    }));
  return {
    today, open: open.length, dueToday: due.filter(entry => entry.followUpOn === today).length,
    overdue: due.filter(entry => entry.followUpOn < today).length,
    outstandingUnits: open.reduce((total, entry) => total + entry.visit.units, 0),
    replenished: work.length - open.length, priorities,
  };
}

export const decisionScenario = {
  name: 'Chennai morning route',
  question: 'Which outlet should I call first, and why?',
  stockouts: [
    { reference: 'Q1', outlet: 'Sri Murugan Stores', product: 'Lime Soda 250 ml', units: 24, daysFromToday: -1, timing: 'Overdue' },
    { reference: 'Q2', outlet: 'Lakshmi Mini Mart', product: 'Cola 250 ml', units: 36, daysFromToday: 0, timing: 'Due today' },
    { reference: 'Q3', outlet: 'Kaveri Provisions', product: 'Mango Drink 500 ml', units: 12, daysFromToday: 0, timing: 'Due today' },
    { reference: 'Q4', outlet: 'Nila Stores', product: 'Orange Drink 500 ml', units: 18, daysFromToday: 1, timing: 'Due tomorrow' },
    { reference: 'Q5', outlet: 'Anbu Supermarket', product: 'Cola 250 ml', units: 48, daysFromToday: 2, timing: 'Due in two days' },
  ],
  closed: [
    { reference: 'R1', outlet: 'Velan Mart', product: 'Orange Drink 500 ml', units: 24, timing: 'Replenished' },
    { reference: 'R2', outlet: 'Parkside Stores', product: 'Lime Soda 250 ml', units: 12, timing: 'Replenished' },
  ],
  example: 'Call Sri Murugan Stores first. Its stockout is overdue, even though Lakshmi Mini Mart needs more units. Confirm 24 units of Lime Soda 250 ml with dispatch.',
} as const;

export function demoVoiceContext(now: string) {
  const today = followUpDate(now, 'Today');
  const priorities = decisionScenario.stockouts.map(({ reference, outlet, product, units, daysFromToday }) => ({
    reference, outlet, product, units,
    followUpOn: new Date(Date.parse(today) + daysFromToday * 86_400_000).toISOString().slice(0, 10),
  }));
  return {
    scenario: decisionScenario.name, today, open: priorities.length,
    dueToday: priorities.filter(row => row.followUpOn === today).length,
    overdue: priorities.filter(row => row.followUpOn < today).length,
    outstandingUnits: priorities.reduce((total, row) => total + row.units, 0),
    replenished: decisionScenario.closed.length,
    recentReplenishments: decisionScenario.closed,
    priorities,
  };
}

export function voiceStockoutLookup(entries: Entry[], outlet: string, product?: string) {
  const normalize = (text: string) => text.trim().normalize('NFC').toLocaleLowerCase('en-IN').replace(/\s+/g, ' ');
  const matches = entries.filter(entry => !entry.scenario && normalize(entry.visit.outlet) === normalize(outlet) &&
    (!product || normalize(entry.visit.product) === normalize(product)));
  const summarize = (entry: Entry) => ({
    id: entry.id, outlet: entry.visit.outlet, product: entry.visit.product, units: entry.visit.units,
    followUpOn: entry.followUpOn, status: entry.outcome ? 'replenished' : 'pending',
    replenishedAt: entry.outcome?.savedAt,
  });
  const pending = matches.filter(entry => !entry.outcome);
  return {
    count: matches.length, pendingCount: pending.length,
    uniquePending: pending.length === 1 ? summarize(pending[0]) : null,
    matches: matches.slice(0, 8).map(summarize),
  };
}
