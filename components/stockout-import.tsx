'use client';

import { useState } from 'react';
import { importExample, importHeader, maxImportRows, previewImport, textRows } from '../lib/stockout-import';
import type { Entry, Submission } from '../lib/field';
import styles from './field-workspace.module.css';

export default function StockoutImport({ save, onSaved }: {
  save: (submission: Submission) => Promise<Entry>;
  onSaved: (entry: Entry) => void;
}) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Submission[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const [saved, setSaved] = useState(0);
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  function review(input: readonly (readonly unknown[])[], spreadsheet: boolean) {
    const { visits, errors } = previewImport(input, new Date().toISOString(), spreadsheet);
    setIssues(errors);
    setFailed(false);
    setSaved(0);
    setRows(visits.map(visit => ({
      id: crypto.randomUUID(), scenario: null, pair: null, source: 'import',
      visit, elapsedMs: 0, edits: null, extractionMs: null,
    })));
  }

  async function selectFile(file: File) {
    setRows([]);
    setIssues([]);
    setSaved(0);
    if (!/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
      setIssues(['Choose an .xlsx workbook under 2 MB.']);
      return;
    }
    setBusy(true);
    try {
      const { readSheet } = await import('read-excel-file/universal');
      review(await readSheet(file, 1), true);
    } catch {
      setIssues(['Could not read the first sheet. Check the file and try again.']);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    setBusy(true);
    setStarted(true);
    setFailed(false);
    try {
      for (let index = saved; index < rows.length; index++) {
        const entry = await save(rows[index]);
        setSaved(index + 1);
        onSaved(entry);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setStarted(false);
    setFailed(false);
    setIssues([]);
    setRows([]);
    setSaved(0);
    setText('');
  }

  return <details className={styles.importPanel}>
    <summary>Import stockouts</summary>
    <p>Import up to {maxImportRows} open stockouts. Use the first sheet of an Excel workbook with the headers below, or paste one stockout per line.</p>
    <p><code>{importHeader.join(' | ')}</code></p>
    {!started && <>
      <label>Excel workbook
        <input type="file" accept=".xlsx" disabled={busy} onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void selectFile(file);
        }} />
      </label>
      <label>Paste plain text
        <textarea rows={3} maxLength={20_000} value={text} placeholder={importExample} disabled={busy}
          onChange={event => { setText(event.target.value); setRows([]); setIssues([]); }} />
      </label>
      <p className={styles.muted}>Separate fields with pipes or tabs. Use YYYY-MM-DD, Today, Tomorrow, or In two days.</p>
      <button disabled={busy || !text.trim()} onClick={() => review(textRows(text), false)}>Preview text</button>
    </>}
    {issues.length > 0 && <div role="alert" className={styles.error}>{issues.map(issue => <p key={issue}>{issue}</p>)}</div>}
    {rows.length > 0 && <div className={styles.importPreview}>
      <p><strong>{rows.length} {rows.length === 1 ? 'row' : 'rows'} ready to review</strong></p>
      <ul className={styles.log}>{rows.map(row => <li key={row.id}>
        <strong>{row.visit.outlet}</strong><span>{row.visit.product} · {row.visit.units} units · {row.visit.followUp}</span>
      </li>)}</ul>
    </div>}
    {failed && <p role="alert" className={styles.error}>Import paused. Retry to continue from the last saved row.</p>}
    {started && <p role="status">{saved} of {rows.length} stockouts saved.</p>}
    <div className={styles.actions}>
      {rows.length > 0 && saved < rows.length && <button className={styles.primary} disabled={busy || issues.length > 0}
        onClick={commit}>{busy ? 'Saving…' : started ? 'Retry import' : `Import ${rows.length} ${rows.length === 1 ? 'stockout' : 'stockouts'}`}</button>}
      {started && saved === rows.length && <button onClick={reset}>Start another import</button>}
    </div>
  </details>;
}
