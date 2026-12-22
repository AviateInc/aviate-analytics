import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildAviateReport, parseFileNumber, type ReportDocument, type ReportPeriods } from '../server/aviate-reporting';

const window = { from: '2026-01-01', to: '2026-12-31' };
const periods: ReportPeriods = { cohort: window, awards: window, purchases: window, asOf: '2026-12-31' };
function document(number: string, fields: Partial<ReportDocument> = {}): ReportDocument {
  return { id: number, number, type: 'QUOTE', status: 'Blue', date: '2026-07-01', created: '2026-07-01', expires: null,
    modified: null, superseded: false, revisionMaster: '', rep: 'Original rep', preparedBy: 'Intake owner', agency: 'Agency',
    contact: 'Purchasing contact', subtotal: 1_000_000, profit: 200_000, ...fields };
}

test('file numbers preserve prefixes and variants across inconsistent revision and purchase suffixes', () => {
  assert.deepEqual(parseFileNumber('8116-q26182-04 - A R-10 -P24'), {
    base: 'Q26182-04A', invoice: '8116', revision: 10, purchase: 24,
  });
  assert.equal(parseFileNumber('G26182-04B-REV2')?.base, 'G26182-04B');
  assert.equal(parseFileNumber('Q26182-04 R1')?.revision, 1);
  assert.equal(parseFileNumber('Q25366-04'), null);
  assert.equal(parseFileNumber('Q26182-04N'), null);
});

test('one first award and multiple pretax purchases use separate periods and staff attribution', () => {
  const rows = [
    document('Q26182-04', { superseded: true }),
    document('Q26182-04-R2', { date: '2026-07-10', rep: 'Revision rep', subtotal: 1_200_000, status: 'Dead' }),
    document('Q26182-04B', { status: 'Purple' }),
    document('8116-Q26182-04', { type: 'ORDER', status: 'Order', date: '2026-08-01', rep: 'Original rep' }),
    document('8116-Q26182-04', { id: 'invoice', type: 'INVOICE', status: 'Order', date: '2026-08-01' }),
    document('8117-Q26182-04-P2', { type: 'ORDER', status: 'Order', date: '2026-09-01', rep: 'Follow-on rep', subtotal: 500_000, profit: 50_000 }),
    document('8118-Q26182-04-P3', { type: 'ORDER', status: 'Cancelled', date: '2026-10-01' }),
  ];
  const report = buildAviateReport(rows, periods, true, null);
  assert.equal(report.cohort.total, 2);
  assert.equal(report.cohort.counts.awarded, 1);
  assert.equal(report.cohort.counts.sourcesSought, 1);
  assert.equal(report.quotes.find(quote => quote.base === 'Q26182-04')?.value, 1_200_000);
  assert.equal(report.awards, 1);
  assert.equal(report.finance.purchases, 2);
  assert.equal(report.finance.orderValue, 1_500_000);
  assert.equal(report.finance.profit, 250_000);
  const original = report.staff?.specialists.find(row => row.name === 'Original rep');
  const assigned = report.staff?.specialists.find(row => row.name === 'Revision rep');
  const followOn = report.staff?.specialists.find(row => row.name === 'Follow-on rep');
  assert.equal(original?.awards, 1);
  assert.equal(original?.monthly.find(row => row.month === '2026-07')?.counts.awarded, 1);
  assert.equal(original?.monthly.find(row => row.month === '2026-08')?.awards, 1);
  assert.equal(assigned?.total, 0);
  assert.equal(assigned?.assigned, 1);
  assert.equal(assigned?.monthly[0].month, '2026-07');
  assert.equal(assigned?.monthly[0].assigned, 1);
  assert.equal(report.quotes.find(row => row.base === 'Q26182-04')?.assignedRep, 'Revision rep');
  assert.equal(followOn?.otherOrderValue, 500_000);
  assert.equal(followOn?.monthly[0].month, '2026-09');
  assert.equal(followOn?.monthly[0].orderValue, 500_000);
  assert.equal(followOn?.monthly[0].awards, 0);
  assert.equal(report.staff?.intake[0].name, 'Intake owner');
  assert.equal(report.monthly.find(row => row.month === '2026-09')?.awards, 0);
  assert.equal(report.monthly.find(row => row.month === '2026-09')?.orderValue, 500_000);
  const publicReport = buildAviateReport(rows, periods, false, null);
  assert.equal(publicReport.staff, null);
  assert.deepEqual(publicReport.contacts, []);
  assert.doesNotMatch(JSON.stringify(publicReport), /Original rep|Revision rep|Follow-on rep|Purchasing contact|Intake owner|assignedRep/);
  const september = { from: '2026-09-01', to: '2026-09-30' };
  const scoped = buildAviateReport(rows, { ...periods, awards: september, purchases: september }, false, null);
  assert.equal(scoped.cohort.counts.awarded, 1);
  assert.equal(scoped.awards, 0);
  assert.equal(scoped.finance.orderValue, 500_000);
});

test('loss boundary, uncertain order evidence and a lone follow-on purchase remain distinct', () => {
  const quote = document('Q26001-01', { date: '2026-01-01', created: '2026-01-01', expires: '2026-01-31', status: 'Yellow' });
  assert.equal(buildAviateReport([quote], { ...periods, asOf: '2026-03-31' }, false, null).quotes[0].outcome, 'open');
  assert.equal(buildAviateReport([quote], { ...periods, asOf: '2026-04-01' }, false, null).quotes[0].outcome, 'expired');
  const legacyOrder = document('8116-Q26001-01', { type: 'ORDER', status: 'Billed', date: '2026-04-01' });
  const legacy = buildAviateReport([quote, legacyOrder], periods, false, null);
  assert.equal(legacy.cohort.counts.review, 1);
  assert.equal(legacy.cohort.winRate, null);
  assert.equal(legacy.evidenceUnavailable, true);
  const purchase = document('8117-Q26001-01-P2', { type: 'ORDER', status: 'Order', date: '2026-04-02' });
  const followOn = buildAviateReport([quote, legacyOrder, purchase], periods, false, null);
  assert.equal(followOn.awards, 0);
  assert.equal(followOn.finance.orderValue, 1_000_000);
  assert.equal(followOn.diagnostics.followOnWithoutAward, 1);
});

test('a reassigned, source-open quote stays in the current rep aging queue after statistical expiry', () => {
  const original = document('Q26001-01', { created: '2026-01-01', date: '2026-01-01', status: 'Yellow', superseded: true });
  const revision = document('Q26001-01-R1', { created: '2026-02-01', date: '2026-02-01', status: 'Yellow', rep: 'Current rep' });
  const report = buildAviateReport([original, revision], { ...periods, asOf: '2026-04-02' }, true, null);
  const owner = report.staff?.specialists.find(row => row.name === 'Original rep');
  const assignee = report.staff?.specialists.find(row => row.name === 'Current rep');
  assert.equal(owner?.monthly[0].counts.expired, 1);
  assert.equal(owner?.assignedAgedOpen, 0);
  assert.equal(assignee?.assignedOpen, 0);
  assert.equal(assignee?.assignedAgedOpen, 1);
  assert.equal(assignee?.monthly[0].month, '2026-01');
  assert.equal(assignee?.monthly[0].assignedAgedOpen, 1);
});
