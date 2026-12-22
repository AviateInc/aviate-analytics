export type DateRange = { from: string; to: string };
export type ReportPeriods = { cohort: DateRange; awards: DateRange; purchases: DateRange; asOf: string };
export type ReportDocument = {
  id: string; number: string; type: string; status: string; date: string | null;
  created: string | null; expires: string | null; modified: string | null; superseded: boolean;
  revisionMaster: string; rep: string; preparedBy: string; agency: string; contact: string;
  subtotal: number | null; profit: number | null;
};

type FileNumber = { base: string; invoice: string | null; revision: number; purchase: number | null };
type Document = ReportDocument & { file: FileNumber };
export const outcomes = ['open', 'approved', 'sourcesSought', 'awarded', 'dead', 'expired', 'withdrawn', 'review'] as const;
export type Outcome = typeof outcomes[number];

export function parseFileNumber(input: string): FileNumber | null {
  const match = /^(?:(\d{4})[\s-]+)?([QWFG])(\d{2})(\d{3})\s*-\s*(\d+)(?:[\s-]*([ABC]))?(.*)$/.exec(input.trim().toUpperCase());
  if (!match) return null;
  const [, invoice, prefix, year, ordinal, sequence, variant, tail] = match;
  const yearNumber = 2000 + Number(year);
  const days = (Date.UTC(yearNumber + 1, 0, 1) - Date.UTC(yearNumber, 0, 1)) / 86_400_000;
  if (Number(ordinal) < 1 || Number(ordinal) > days) return null;
  let revision = 0;
  let purchase: number | null = null;
  let remainder = tail;
  while (remainder) {
    const modifier = /^[\s-]*(REV|R|P)[\s-]*(\d+)/.exec(remainder);
    if (!modifier) return null;
    const value = Number(modifier[2]);
    if (!Number.isSafeInteger(value) || value < 1) return null;
    if (modifier[1] === 'P') {
      if (purchase !== null) return null;
      purchase = value;
    } else {
      if (revision) return null;
      revision = value;
    }
    remainder = remainder.slice(modifier[0].length);
  }
  return { base: `${prefix}${year}${ordinal}-${sequence}${variant ?? ''}`, invoice: invoice ?? null, revision, purchase };
}

type Transaction = { base: string; invoice: string | null; purchase: number | null; date: string | null;
  value: number | null; profit: number | null; rep: string; isAward: boolean };
type Opportunity = { base: string; quote: Document | null; original: Document | null; created: string | null;
  agency: string; contact: string; outcome: Outcome; agedOpen: boolean; transactions: Transaction[] };
type SourceException = { id: string; number: string; status: string; reason: string };

const cancelled = new Set(['CANCELLED', 'CANCELED', 'VOID', 'VOIDED']);
const statusOf = (doc: ReportDocument) => doc.status.trim().toUpperCase();
const typeOf = (doc: ReportDocument) => doc.type.trim().toUpperCase();
const label = (value: string) => value.trim() || 'Unassigned';
const validDate = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-01-01' ? value : null;
const beforeCutoff = (date: string | null, asOf: string) => date === null || date <= asOf;
const inRange = (date: string | null, range: DateRange) => date !== null && date >= range.from && date <= range.to;
const daysBetween = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86_400_000;
const compareDate = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '');
const effectiveDate = (doc: ReportDocument) => validDate(doc.date) ?? validDate(doc.created);
const byRecency = (a: Document, b: Document) => compareDate(b.modified, a.modified)
  || compareDate(effectiveDate(b), effectiveDate(a)) || b.file.revision - a.file.revision
  || b.id.localeCompare(a.id, 'en', { numeric: true });

function chooseOutcome(quote: Document | null, transactions: Transaction[], unconfirmedOrder: boolean, asOf: string): Outcome {
  if (transactions.some(order => order.isAward)) return 'awarded';
  if (!quote) return 'review';
  const status = statusOf(quote);
  if (['PURPLE', 'SOURCES SOUGHT', 'SOURCES-SOUGHT'].includes(status)) return 'sourcesSought';
  if (cancelled.has(status) || ['PASSED', 'NO BID', 'NO-BID'].includes(status)) return 'withdrawn';
  if (unconfirmedOrder || transactions.length > 0) return 'review';
  if (['GRAY', 'GREY', 'DEAD', 'LOST'].includes(status)) return 'dead';
  const approved = ['BLUE', 'APPROVED', 'SUBMITTED', 'APPROVED / SUBMITTED', 'QUOTED'].includes(status);
  if (!approved && !['OPEN', 'YELLOW'].includes(status)) return 'review';
  const date = validDate(quote.date);
  const expiration = validDate(quote.expires);
  const limit = expiration && (!date || expiration >= date) ? expiration : date;
  if (!limit) return 'review';
  if (daysBetween(limit, asOf) >= 60) return 'expired';
  return approved ? 'approved' : 'open';
}

function groupOrders(orders: Document[], base: string, invoiceConflicts: Set<string>, diagnostics: Diagnostics): Transaction[] {
  const latest = new Map<string, { order: Document; invoice: string | null; purchase: number | null }>();
  const explicitInvoices = new Map<number, Set<string>>();
  const invoicePurchases = new Map<string, Set<number>>();
  for (const order of orders) {
    const { invoice, purchase } = order.file;
    if (order.superseded || !invoice || purchase === null) continue;
    const purchases = invoicePurchases.get(invoice) ?? new Set<number>();
    purchases.add(purchase);
    invoicePurchases.set(invoice, purchases);
  }
  for (const order of orders) {
    if (order.superseded || !order.file.invoice) continue;
    const purchases = invoicePurchases.get(order.file.invoice);
    const slot = order.file.purchase ?? (purchases?.size === 1 ? [...purchases][0] : 1);
    const invoices = explicitInvoices.get(slot) ?? new Set<string>();
    invoices.add(order.file.invoice);
    explicitInvoices.set(slot, invoices);
  }
  for (const order of orders.sort(byRecency)) {
    if (order.superseded) continue;
    const slot = order.file.purchase ?? 1;
    const invoices = explicitInvoices.get(slot);
    if (!order.file.invoice && invoices && invoices.size > 1) {
      diagnostics.ambiguousTransactions++;
      continue;
    }
    const invoice = order.file.invoice ?? (invoices?.size === 1 ? [...invoices][0] : null);
    if (invoice && invoiceConflicts.has(invoice)) continue;
    const purchases = invoice ? invoicePurchases.get(invoice) : undefined;
    if (purchases && purchases.size > 1) {
      diagnostics.ambiguousTransactions++;
      continue;
    }
    const purchase = order.file.purchase ?? (purchases?.size === 1 ? [...purchases][0] : null);
    const key = invoice ? `invoice:${invoice}` : `purchase:${slot}`;
    if (latest.has(key)) diagnostics.duplicateOrderRecords++;
    else latest.set(key, { order, invoice, purchase });
  }
  const transactions: Transaction[] = [];
  for (const { order, invoice, purchase } of latest.values()) {
    if (cancelled.has(statusOf(order))) continue;
    if (statusOf(order) !== 'ORDER') continue;
    const date = validDate(order.date);
    if (!date) diagnostics.undatedOrders++;
    transactions.push({ base, invoice, purchase, date,
      value: order.subtotal, profit: order.profit, rep: label(order.rep), isAward: false });
  }
  transactions.sort((a, b) => compareDate(a.date ?? '9999-12-31', b.date ?? '9999-12-31')
    || (a.purchase ?? 1) - (b.purchase ?? 1));
  const award = transactions.find(order => (order.purchase ?? 1) === 1);
  if (award) award.isAward = true;
  else if (transactions.length) diagnostics.followOnWithoutAward++;
  return transactions;
}

type Diagnostics = {
  unsupportedFiles: number; conflictingMasters: number; legacyOrderTypes: number; exactOrderStatuses: number;
  conflictingInvoices: number; ambiguousTransactions: number; duplicateOrderRecords: number;
  undatedOrders: number; followOnWithoutAward: number; missingCohortDates: number; creationDateFallbacks: number;
};

export function buildAviateReport(rows: ReportDocument[], periods: ReportPeriods, management: boolean, importedAt: string | null) {
  const diagnostics: Diagnostics = { unsupportedFiles: 0, conflictingMasters: 0, legacyOrderTypes: 0,
    exactOrderStatuses: 0, conflictingInvoices: 0, ambiguousTransactions: 0, duplicateOrderRecords: 0,
    undatedOrders: 0, followOnWithoutAward: 0, missingCohortDates: 0, creationDateFallbacks: 0 };
  const groups = new Map<string, { quotes: Document[]; orders: Document[] }>();
  const invoiceOwners = new Map<string, string>();
  const conflictingInvoices = new Set<string>();
  const issueGroups = new Map<string, SourceException[]>();
  function flag(row: ReportDocument, reason: string) {
    const records = issueGroups.get(reason) ?? [];
    if (records.length < 25) records.push({ id: row.id, number: row.number, status: row.status, reason });
    issueGroups.set(reason, records);
  }
  let coverage: string | null = null;

  for (const row of rows) {
    const type = typeOf(row);
    const status = statusOf(row);
    if (type !== 'QUOTE' && type !== 'ORDER' && (status !== 'ORDER' || type === 'INVOICE')) continue;
    const date = effectiveDate(row);
    if (date && (!coverage || date > coverage)) coverage = date;
    if (!beforeCutoff(date, periods.asOf)) continue;
    if (status === 'ORDER') diagnostics.exactOrderStatuses++;
    if (type === 'ORDER' && status !== 'ORDER' && !cancelled.has(status)) {
      diagnostics.legacyOrderTypes++;
      flag(row, 'Order document without Order status');
    }
    const parsed = parseFileNumber(row.number);
    const master = parseFileNumber(row.revisionMaster);
    if (parsed && master && master.base !== parsed.base) {
      diagnostics.conflictingMasters++;
      flag(row, 'Revision reference points to a different file');
    }
    const file = parsed ?? (!row.number.trim() ? master : null);
    if (!file) {
      diagnostics.unsupportedFiles++;
      flag(row, 'Unsupported file number');
      continue;
    }
    const document: Document = { ...row, file };
    const group = groups.get(file.base) ?? { quotes: [], orders: [] };
    groups.set(file.base, group);
    const order = type === 'ORDER' || status === 'ORDER';
    if (order) {
      group.orders.push(document);
      if (file.invoice && !row.superseded && (status === 'ORDER' || cancelled.has(status))) {
        const owner = invoiceOwners.get(file.invoice);
        if (owner && owner !== file.base) conflictingInvoices.add(file.invoice);
        else invoiceOwners.set(file.invoice, file.base);
      }
    }
    if (type === 'QUOTE' && (file.purchase ?? 1) === 1 && !file.invoice) group.quotes.push(document);
  }
  diagnostics.conflictingInvoices = conflictingInvoices.size;

  const opportunities: Opportunity[] = [];
  for (const [base, group] of groups) {
    const quotes = group.quotes.sort((a, b) => a.file.revision - b.file.revision
      || compareDate(validDate(a.created) ?? effectiveDate(a) ?? '9999-12-31', validDate(b.created) ?? effectiveDate(b) ?? '9999-12-31')
      || a.id.localeCompare(b.id, 'en', { numeric: true }));
    const original = quotes.find(quote => quote.file.revision === 0) ?? null;
    const current = quotes.filter(quote => !quote.superseded).sort((a, b) => b.file.revision - a.file.revision || byRecency(a, b))[0] ?? null;
    const origin = original ?? quotes[0];
    const created = origin ? validDate(origin.created) ?? validDate(origin.date) : null;
    if (origin && !validDate(origin.created) && created) diagnostics.creationDateFallbacks++;
    if (current && !created) {
      diagnostics.missingCohortDates++;
      flag(current, 'Missing cohort date');
    }
    for (const order of group.orders) {
      if (order.file.invoice && conflictingInvoices.has(order.file.invoice)) flag(order, 'Invoice appears on multiple files');
      if (statusOf(order) === 'ORDER' && !validDate(order.date)) flag(order, 'Missing award or purchase date');
    }
    const transactions = group.orders.some(doc => statusOf(doc) === 'ORDER')
      ? groupOrders(group.orders, base, conflictingInvoices, diagnostics) : [];
    if (!current && !transactions.length) continue;
    const unconfirmedOrder = group.orders.some(doc => !doc.superseded && statusOf(doc) !== 'ORDER' && !cancelled.has(statusOf(doc)));
    const outcome = chooseOutcome(current, transactions, unconfirmedOrder, periods.asOf);
    const openDate = created ?? (current ? effectiveDate(current) : null);
    const sourceOpen = current && ['OPEN', 'YELLOW'].includes(statusOf(current));
    opportunities.push({ base, quote: current, original, created,
      agency: (origin?.agency || current?.agency || group.orders[0]?.agency)?.trim() || 'Unknown agency',
      contact: (origin?.contact || current?.contact || group.orders[0]?.contact)?.trim() || 'Unknown contact',
      outcome, agedOpen: outcome !== 'awarded' && !!sourceOpen && !!openDate && daysBetween(openDate, periods.asOf) > 30, transactions });
  }

  const cohort = opportunities.filter(opportunity => opportunity.quote && inRange(opportunity.created, periods.cohort));
  const awards = opportunities.flatMap(opportunity => opportunity.transactions.filter(order => order.isAward && inRange(order.date, periods.awards)));
  const purchases = opportunities.flatMap(opportunity => opportunity.transactions.filter(order => inRange(order.date, periods.purchases)));
  const evidenceUnavailable = diagnostics.exactOrderStatuses === 0 && diagnostics.legacyOrderTypes > 0;
  const cohortSummary = summarizeCohort(cohort, evidenceUnavailable);
  const finance = summarizePurchases(purchases);
  const agency = breakdown(opportunities, cohort, awards, purchases, row => row.agency, evidenceUnavailable);
  const staff = management ? staffBreakdown(opportunities, cohort, awards, purchases, evidenceUnavailable) : null;
  const contacts = management ? breakdown(opportunities, cohort, awards, purchases,
    row => `${row.agency} / ${row.contact}`, evidenceUnavailable) : [];
  return {
    periods, coverage, importedAt, evidenceUnavailable, diagnostics, exceptions: [...issueGroups.values()].flat(), cohort: cohortSummary,
    awards: awards.length, finance, agency, staff, contacts,
    monthly: monthlyActivity({ cohort, assigned: cohort, awards, purchases }, evidenceUnavailable),
    quotes: cohort.sort((a, b) => compareDate(b.created, a.created) || a.base.localeCompare(b.base)).map(row => ({
      base: row.base, number: row.quote!.number, agency: row.agency, created: row.created!, outcome: row.outcome,
      sourceStatus: row.quote!.status, value: row.quote!.subtotal, agedOpen: row.agedOpen,
      ...(management ? { originalRep: label(row.original?.rep ?? ''), assignedRep: label(row.quote!.rep),
        preparedBy: label(row.original?.preparedBy ?? '') } : {}),
    })),
    bpas: opportunities.filter(row => row.transactions.length > 1 || row.transactions.some(order => (order.purchase ?? 1) > 1))
      .filter(row => row.transactions.some(order => inRange(order.date, periods.purchases)))
      .map(row => ({ base: row.base, agency: row.agency, ...summarizePurchases(row.transactions),
        ...(management ? { originalRep: label(row.original?.rep ?? '') } : {}),
        transactions: row.transactions.map(({ rep, ...order }) => management ? { ...order, rep } : order),
      })),
  };
}

type CohortSummary = ReturnType<typeof summarizeCohort>;
type FinanceSummary = ReturnType<typeof summarizePurchases>;
type Activity = { cohort: Opportunity[]; assigned: Opportunity[]; awards: Transaction[]; purchases: Transaction[] };

function activityFor(groups: Map<string, Activity>, key: string) {
  let activity = groups.get(key);
  if (!activity) {
    activity = { cohort: [], assigned: [], awards: [], purchases: [] };
    groups.set(key, activity);
  }
  return activity;
}

function summarizeWorkload(assigned: Opportunity[]) {
  let assignedOpen = 0;
  let assignedAgedOpen = 0;
  for (const quote of assigned) {
    if (quote.outcome === 'open' || quote.outcome === 'approved') assignedOpen++;
    if (quote.agedOpen) assignedAgedOpen++;
  }
  return { assigned: assigned.length, assignedOpen, assignedAgedOpen };
}

function summarizeCohort(rows: Opportunity[], evidenceUnavailable: boolean) {
  const counts = Object.fromEntries(outcomes.map(outcome => [outcome, 0])) as Record<Outcome, number>;
  let quotedValue = 0;
  let agedOpen = 0;
  let missingQuoteValues = 0;
  for (const row of rows) {
    counts[row.outcome]++;
    if (row.agedOpen) agedOpen++;
    if (!['review', 'withdrawn', 'sourcesSought'].includes(row.outcome)) {
      if (row.quote?.subtotal == null) missingQuoteValues++;
      else quotedValue += row.quote.subtotal;
    }
  }
  const eligible = counts.awarded + counts.dead + counts.expired + counts.open + counts.approved;
  return { total: rows.length, counts, eligible, quotedValue, missingQuoteValues, agedOpen,
    winRate: !evidenceUnavailable && eligible ? counts.awarded / eligible : null };
}

function summarizePurchases(rows: Transaction[]) {
  let orderValue = 0;
  let profit = 0;
  let marginValue = 0;
  let marginProfit = 0;
  let ratioTotal = 0;
  let marginCount = 0;
  let missingValues = 0;
  let missingProfit = 0;
  for (const row of rows) {
    if (row.value === null) missingValues++;
    else orderValue += row.value;
    if (row.profit === null) missingProfit++;
    else profit += row.profit;
    if (row.value !== null && row.value > 0 && row.profit !== null) {
      marginValue += row.value;
      marginProfit += row.profit;
      ratioTotal += row.profit / row.value;
      marginCount++;
    }
  }
  return { purchases: rows.length, orderValue, profit, missingValues, missingProfit,
    weightedMargin: marginValue > 0 ? marginProfit / marginValue : null,
    averageMargin: marginCount ? ratioTotal / marginCount : null };
}

function monthlyActivity(activity: Activity, evidenceUnavailable: boolean) {
  const months = new Map<string, Activity>();
  for (const row of activity.cohort) activityFor(months, row.created!.slice(0, 7)).cohort.push(row);
  for (const row of activity.assigned) activityFor(months, row.created!.slice(0, 7)).assigned.push(row);
  for (const row of activity.awards) activityFor(months, row.date!.slice(0, 7)).awards.push(row);
  for (const row of activity.purchases) activityFor(months, row.date!.slice(0, 7)).purchases.push(row);
  return [...months.keys()].sort().map(month => {
    const group = months.get(month)!;
    return { month, ...summarizeCohort(group.cohort, evidenceUnavailable), ...summarizeWorkload(group.assigned),
      awards: group.awards.length, ...summarizePurchases(group.purchases) };
  });
}

type Breakdown = CohortSummary & FinanceSummary & { name: string; awards: number };
function breakdown(all: Opportunity[], cohort: Opportunity[], awards: Transaction[], purchases: Transaction[],
  groupBy: (row: Opportunity) => string, evidenceUnavailable: boolean): Breakdown[] {
  const index = new Map(all.map(row => [row.base, groupBy(row)]));
  const groups = new Map<string, { cohort: Opportunity[]; awards: number; purchases: Transaction[] }>();
  function at(name: string) {
    const group = groups.get(name) ?? { cohort: [], awards: 0, purchases: [] };
    groups.set(name, group);
    return group;
  }
  for (const row of cohort) at(index.get(row.base)!).cohort.push(row);
  for (const row of awards) at(index.get(row.base)!).awards++;
  for (const row of purchases) at(index.get(row.base)!).purchases.push(row);
  return [...groups.entries()].map(([name, group]) => ({ name, awards: group.awards,
    ...summarizeCohort(group.cohort, evidenceUnavailable), ...summarizePurchases(group.purchases),
  })).sort((a, b) => b.total - a.total || b.orderValue - a.orderValue || a.name.localeCompare(b.name));
}

function staffBreakdown(all: Opportunity[], cohort: Opportunity[], awards: Transaction[], purchases: Transaction[], evidenceUnavailable: boolean) {
  const owner = new Map(all.map(row => [row.base, label(row.original?.rep ?? '')]));
  const reps = new Map<string, Activity>();
  for (const row of cohort) {
    activityFor(reps, owner.get(row.base)!).cohort.push(row);
    activityFor(reps, label(row.quote!.rep)).assigned.push(row);
  }
  for (const row of awards) activityFor(reps, owner.get(row.base)!).awards.push(row);
  for (const row of purchases) activityFor(reps, row.rep).purchases.push(row);
  return {
    specialists: [...reps.keys()].sort().map(name => {
      const activity = reps.get(name)!;
      let ownOrderValue = 0;
      let otherOrderValue = 0;
      let unknownOwnerValue = 0;
      for (const order of activity.purchases) {
        const original = owner.get(order.base);
        if (original === 'Unassigned') unknownOwnerValue += order.value ?? 0;
        else if (original === name) ownOrderValue += order.value ?? 0;
        else otherOrderValue += order.value ?? 0;
      }
      return { name, ...summarizeCohort(activity.cohort, evidenceUnavailable), ...summarizeWorkload(activity.assigned),
        awards: activity.awards.length, ...summarizePurchases(activity.purchases), ownOrderValue, otherOrderValue, unknownOwnerValue,
        monthly: monthlyActivity(activity, evidenceUnavailable) };
    }),
    intake: [...new Set(cohort.map(row => label(row.original?.preparedBy ?? '')))].sort().map(name => ({
      name, ...summarizeCohort(cohort.filter(row => label(row.original?.preparedBy ?? '') === name), evidenceUnavailable),
    })),
  };
}

export type AviateReport = ReturnType<typeof buildAviateReport>;
