import { followUpDate, followUps, visitSchema, type Visit } from './field';

export const maxImportRows = 50;
export const importHeader = ['Outlet', 'Product', 'Units', 'Follow-up'] as const;
export const importExample = 'Nila Stores | Lime Soda 250 ml | 24 | Tomorrow';

export function textRows(text: string) {
  return text.split(/\r?\n/).map(line => line.split(line.includes('\t') ? '\t' : '|'));
}

export function previewImport(rows: readonly (readonly unknown[])[], now: string, needsHeader: boolean) {
  const content = rows.map((cells, index) => ({ cells, line: index + 1 }))
    .filter(({ cells }) => cells.some(value => typeof value === 'string' ? Boolean(value.trim()) : value !== null && value !== undefined));
  const normalized = (value: unknown) => typeof value === 'string' ? value.toLowerCase().replace(/[^a-z]/g, '') : '';
  const names = content[0]?.cells.map(normalized) ?? [];
  const columns = importHeader.map(name => names.indexOf(normalized(name)));
  const hasHeader = columns.every(index => index >= 0);
  if (needsHeader && !hasHeader) return { visits: [], errors: ['The first sheet needs Outlet, Product, Units and Follow-up headers.'] };
  const data = hasHeader ? content.slice(1) : content;
  if (!data.length) return { visits: [], errors: ['Add at least one stockout row.'] };
  if (data.length > maxImportRows) return { visits: [], errors: [`Import up to ${maxImportRows} rows at a time.`] };

  const visits: Visit[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const { cells, line } of data) {
    if (!hasHeader && cells.length !== importHeader.length) {
      errors.push(`Row ${line}: use four fields separated by pipes or tabs.`);
      continue;
    }
    const [outlet, product, units, dateCell] = hasHeader ? columns.map(column => cells[column]) : cells;
    const text = typeof dateCell === 'string' ? dateCell.trim() : '';
    const relative = followUps.find(option => option.toLowerCase() === text.toLowerCase());
    const followUp = dateCell instanceof Date && Number.isFinite(dateCell.getTime()) ? dateCell.toISOString().slice(0, 10) : relative ?? text;
    const result = visitSchema.safeParse({ outlet, product, units: typeof units === 'boolean' ? undefined : units, followUp });
    if (!result.success) {
      errors.push(`Row ${line}: check outlet and product names, units (1–1000) and a valid follow-up date.`);
      continue;
    }
    const visit = { ...result.data, followUp: followUpDate(now, result.data.followUp) };
    const key = JSON.stringify([visit.outlet, visit.product, visit.units, visit.followUp]).normalize('NFC').toLocaleLowerCase('en-IN');
    if (seen.has(key)) {
      errors.push(`Row ${line}: this stockout is already in the import.`);
      continue;
    }
    seen.add(key);
    visits.push(visit);
  }
  return { visits, errors };
}
