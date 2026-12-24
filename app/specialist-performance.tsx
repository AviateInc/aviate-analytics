import { ArrowDownToLine } from "lucide-react";
import { useState } from "react";
import type { AviateReport } from "../server/aviate-reporting";
import { downloadCsv } from "./csv";
import {
    monthInPeriod,
    specialistPerformanceCsv,
    specialistQuoteCsv,
    specialistQuotes,
    type Specialist,
} from "./specialist-csv";
type Props = {
    specialists: Specialist[];
    quotes: AviateReport["quotes"];
    periods: AviateReport["periods"];
    evidenceUnavailable: boolean;
};

const displayNumber = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const monthName = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});
const percent = (value: number | null) => (value === null ? "—" : (value * 100).toFixed(1) + "%");

export default function SpecialistPerformance({
    specialists,
    quotes,
    periods,
    evidenceUnavailable,
}: Props) {
    const [name, setName] = useState("");
    const [limit, setLimit] = useState(50);
    const selected = specialists.find((person) => person.name === name);
    const number = (value: number) => displayNumber.format(value);
    const money = (value: number) => dollars.format(value / 100);
    const orderNumber = (value: number) => (evidenceUnavailable ? "—" : number(value));
    const orderMoney = (value: number) => (evidenceUnavailable ? "—" : money(value));
    const visibleQuotes = selected ? specialistQuotes(quotes, selected.name) : [];

    function select(value: string) {
        setName(value);
        setLimit(50);
    }

    return (
        <>
            <section className="card table-card">
                <div className="card-heading">
                    <div>
                        <h2>Contract Specialist performance</h2>
                        <p>
                            Opportunity and win credit follow the original Sales Rep. Current
                            assignments follow the latest active quote. Recorded order documents and
                            confirmed purchases follow the Sales Rep on each document.
                        </p>
                    </div>
                </div>

                <div className="table-filters">
                    <label className="specialist-select">
                        Contract Specialist
                        <select
                            value={selected?.name ?? ""}
                            onChange={(event) => select(event.target.value)}
                        >
                            <option value="">All specialists</option>
                            {specialists.map((person) => (
                                <option key={person.name} value={person.name}>
                                    {person.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    {selected && (
                        <button
                            type="button"
                            className="secondary specialist-summary-export"
                            onClick={() => {
                                const file = specialistPerformanceCsv(
                                    selected,
                                    periods,
                                    evidenceUnavailable,
                                    "summary",
                                );
                                downloadCsv(file.filename, file.header, file.rows);
                            }}
                        >
                            <ArrowDownToLine size={16} /> Export summary CSV
                        </button>
                    )}
                </div>

                {!selected && (
                    <div className="table-scroll">
                        <table>
                            <thead>
                                <tr>
                                    <th>Specialist</th>
                                    <th>Originated</th>
                                    <th>Assigned</th>
                                    <th>Active pipeline</th>
                                    <th>Source open over 30 days</th>
                                    <th>Pretax quote value</th>
                                    <th>Order documents</th>
                                    <th>Document subtotal</th>
                                    <th>Cohort wins</th>
                                    <th>Cohort losses</th>
                                    <th>Cohort win rate</th>
                                    <th>Awards received</th>
                                    <th>Purchases</th>
                                    <th>Order value</th>
                                    <th>Profit</th>
                                    <th>Weighted margin</th>
                                </tr>
                            </thead>

                            <tbody>
                                {specialists.map((person) => (
                                    <tr key={person.name}>
                                        <th scope="row">
                                            <button
                                                type="button"
                                                className="specialist-link"
                                                onClick={() => select(person.name)}
                                            >
                                                {person.name}
                                            </button>
                                        </th>
                                        <td>{number(person.total)}</td>
                                        <td>{number(person.assigned)}</td>
                                        <td>{number(person.assignedOpen)}</td>
                                        <td>{number(person.assignedAgedOpen)}</td>
                                        <td>{money(person.quotedValue)}</td>
                                        <td>{number(person.orderDocumentCount)}</td>
                                        <td>{money(person.orderDocumentSubtotal)}</td>
                                        <td>{orderNumber(person.counts.awarded)}</td>
                                        <td>{number(person.losses)}</td>
                                        <td>{percent(person.winRate)}</td>
                                        <td>{orderNumber(person.awards)}</td>
                                        <td>{orderNumber(person.purchases)}</td>
                                        <td>{orderMoney(person.orderValue)}</td>
                                        <td>{orderMoney(person.profit)}</td>
                                        <td>{percent(person.weightedMargin)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {!specialists.length && (
                            <p className="no-results">
                                No specialist activity in the selected periods.
                            </p>
                        )}
                    </div>
                )}
            </section>

            {selected && (
                <>
                    <div className="metrics" aria-label={selected.name + " performance summary"}>
                        {[
                            [
                                "Opportunities originated",
                                number(selected.total),
                                "Pretax quotes: " + money(selected.quotedValue),
                            ],
                            [
                                "Current assignments",
                                number(selected.assigned),
                                number(selected.assignedOpen) + " in active pipeline",
                            ],
                            [
                                "Source open over 30 days",
                                number(selected.assignedAgedOpen),
                                "As of " + periods.asOf,
                            ],
                            [
                                "Recorded order documents",
                                number(selected.orderDocumentCount),
                                "Known pretax document subtotal " +
                                    money(selected.orderDocumentSubtotal),
                            ],
                            [
                                "Cohort win rate",
                                percent(selected.winRate),
                                orderNumber(selected.counts.awarded) +
                                    " wins and " +
                                    number(selected.losses) +
                                    " losses",
                            ],
                            [
                                "Awards received",
                                orderNumber(selected.awards),
                                "First awards in the award period",
                            ],
                            [
                                "Order value",
                                orderMoney(selected.orderValue),
                                orderNumber(selected.purchases) +
                                    " purchases in the purchase period",
                            ],
                            [
                                "Orders on own opportunities",
                                orderMoney(selected.ownOrderValue),
                                "Credited purchase dollars",
                            ],
                            [
                                "Orders on others’ opportunities",
                                orderMoney(selected.otherOrderValue),
                                "Credited purchase dollars",
                            ],
                            [
                                "Orders with unknown original owner",
                                orderMoney(selected.unknownOwnerValue),
                                "Credited purchase dollars",
                            ],
                            [
                                "Profit",
                                orderMoney(selected.profit),
                                "Weighted margin " + percent(selected.weightedMargin),
                            ],
                        ].map(([label, value, detail]) => (
                            <section className="metric" key={label}>
                                <div>
                                    <p>{label}</p>
                                </div>
                                <strong>{value}</strong>
                                <small>{detail}</small>
                            </section>
                        ))}
                    </div>

                    <section className="card table-card">
                        <div className="card-heading">
                            <div>
                                <h2>Monthly specialist activity</h2>
                                <p>
                                    Originations and current assignments are grouped by opportunity
                                    creation month. Awards and purchases use their own periods.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="secondary"
                                onClick={() => {
                                    const file = specialistPerformanceCsv(
                                        selected,
                                        periods,
                                        evidenceUnavailable,
                                    );
                                    downloadCsv(file.filename, file.header, file.rows);
                                }}
                            >
                                <ArrowDownToLine size={16} /> Export performance CSV
                            </button>
                        </div>

                        <div className="table-scroll">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Month</th>
                                        <th>Originated</th>
                                        <th>Assigned</th>
                                        <th>Active pipeline</th>
                                        <th>Source open over 30 days</th>
                                        <th>Pretax quote value</th>
                                        <th>Order documents</th>
                                        <th>Document subtotal</th>
                                        <th>Cohort wins</th>
                                        <th>Cohort losses</th>
                                        <th>Cohort win rate</th>
                                        <th>Awards received</th>
                                        <th>Purchases</th>
                                        <th>Order value</th>
                                        <th>Profit</th>
                                        <th>Weighted margin</th>
                                    </tr>
                                </thead>

                                <tbody>
                                    {selected.monthly.map((row) => {
                                        const creation = monthInPeriod(row.month, periods.cohort);
                                        const award = monthInPeriod(row.month, periods.awards);
                                        const purchase = monthInPeriod(
                                            row.month,
                                            periods.purchases,
                                        );
                                        return (
                                            <tr key={row.month}>
                                                <th scope="row">
                                                    {monthName.format(
                                                        new Date(row.month + "-01T00:00:00Z"),
                                                    )}
                                                </th>
                                                <td>{creation ? number(row.total) : "—"}</td>
                                                <td>{creation ? number(row.assigned) : "—"}</td>
                                                <td>{creation ? number(row.assignedOpen) : "—"}</td>
                                                <td>
                                                    {creation ? number(row.assignedAgedOpen) : "—"}
                                                </td>
                                                <td>{creation ? money(row.quotedValue) : "—"}</td>
                                                <td>
                                                    {purchase
                                                        ? number(row.orderDocumentCount)
                                                        : "—"}
                                                </td>
                                                <td>
                                                    {purchase
                                                        ? money(row.orderDocumentSubtotal)
                                                        : "—"}
                                                </td>
                                                <td>
                                                    {creation
                                                        ? orderNumber(row.counts.awarded)
                                                        : "—"}
                                                </td>
                                                <td>{creation ? number(row.losses) : "—"}</td>
                                                <td>{creation ? percent(row.winRate) : "—"}</td>
                                                <td>{award ? orderNumber(row.awards) : "—"}</td>
                                                <td>
                                                    {purchase ? orderNumber(row.purchases) : "—"}
                                                </td>
                                                <td>
                                                    {purchase ? orderMoney(row.orderValue) : "—"}
                                                </td>
                                                <td>{purchase ? orderMoney(row.profit) : "—"}</td>
                                                <td>
                                                    {purchase ? percent(row.weightedMargin) : "—"}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <section className="card table-card">
                        <div className="card-heading">
                            <div>
                                <h2>Specialist quote register</h2>
                                <p>
                                    {number(visibleQuotes.length)} opportunities originated by or
                                    currently assigned to {selected.name}.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="secondary"
                                disabled={!visibleQuotes.length}
                                onClick={() => {
                                    const file = specialistQuoteCsv(
                                        selected.name,
                                        visibleQuotes,
                                        periods,
                                    );
                                    downloadCsv(file.filename, file.header, file.rows);
                                }}
                            >
                                <ArrowDownToLine size={16} /> Export quote register CSV
                            </button>
                        </div>

                        <div className="table-scroll">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Base file</th>
                                        <th>Agency</th>
                                        <th>Created</th>
                                        <th>Aviate DocStatus</th>
                                        <th>QuoteWerks status</th>
                                        <th>Award document</th>
                                        <th>Original Sales Rep</th>
                                        <th>Assigned Sales Rep</th>
                                        <th>Pretax quote value</th>
                                    </tr>
                                </thead>

                                <tbody>
                                    {visibleQuotes.slice(0, limit).map((quote) => (
                                        <tr key={quote.base}>
                                            <th scope="row">{quote.base}</th>
                                            <td>{quote.agency}</td>
                                            <td>{quote.created}</td>
                                            <td>{quote.docStatus}</td>
                                            <td>{quote.sourceStatus || "—"}</td>
                                            <td>{quote.awardDocument?.number || "—"}</td>
                                            <td>{quote.originalRep}</td>
                                            <td>{quote.assignedRep}</td>
                                            <td>
                                                {quote.value === null ? "—" : money(quote.value)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {!visibleQuotes.length && (
                                <p className="no-results">
                                    There are no matching quotes in the creation period.
                                </p>
                            )}
                        </div>

                        {visibleQuotes.length > limit && (
                            <button
                                className="secondary show-quotes"
                                onClick={() => setLimit((value) => value + 50)}
                            >
                                Show more quotes
                            </button>
                        )}
                    </section>
                </>
            )}
        </>
    );
}
