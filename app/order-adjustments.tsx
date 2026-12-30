"use client";

import { ArrowDownToLine } from "lucide-react";
import { useState } from "react";
import type { AviateReport } from "../server/aviate-reporting";
import { downloadCsv } from "./csv";
import { orderAdjustmentsCsv } from "./dashboard-csv";

export default function OrderAdjustments({
    rows,
}: {
    rows: AviateReport["documentedOrderAdjustments"];
}) {
    const [search, setSearch] = useState("");
    const query = search.trim().toLowerCase();
    const matching = rows.filter((row) =>
        Object.values(row).some((value) => value?.toLowerCase().includes(query)),
    );

    function exportAdjustments() {
        const exportData = orderAdjustmentsCsv(matching);
        downloadCsv(exportData.filename, exportData.header, exportData.rows);
    }

    return (
        <section className="card table-card" aria-labelledby="order-adjustments-heading">
            <div className="card-heading">
                <div>
                    <h2 id="order-adjustments-heading">Documented order adjustments</h2>
                    <p>Source-backed corrections recorded for Intake and QA review.</p>
                </div>
            </div>
            <div className="table-filters">
                <input
                    aria-label="Search order adjustments"
                    placeholder="Search file, invoice or evidence"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                />
                <button
                    className="secondary"
                    type="button"
                    onClick={exportAdjustments}
                    disabled={!matching.length}
                >
                    <ArrowDownToLine size={16} /> Export adjustments CSV
                </button>
            </div>
            {matching.length ? (
                <div className="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th scope="col">Aviate file</th>
                                <th scope="col">Recorded</th>
                                <th scope="col">Source records</th>
                                <th scope="col">Adjustment and evidence</th>
                            </tr>
                        </thead>
                        <tbody>
                            {matching.map((row) => (
                                <tr key={`${row.quoteWerksId}:${row.category}:${row.documentedOn}`}>
                                    <th scope="row">{row.file}</th>
                                    <td>{row.documentedOn}</td>
                                    <td>
                                        <div>
                                            QuoteWerks {row.quoteWerksNumber} ({row.quoteWerksId})
                                        </div>
                                        <div>
                                            Tracker{" "}
                                            {row.trackerNumber
                                                ? `${row.trackerNumber} (${row.trackerId})`
                                                : "—"}
                                        </div>
                                    </td>
                                    <td>
                                        <div>
                                            <strong>{row.category}</strong>
                                        </div>
                                        <div>{row.adjustment}</div>
                                        <div>{row.evidence}</div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p>No documented adjustments match your search.</p>
            )}
        </section>
    );
}
