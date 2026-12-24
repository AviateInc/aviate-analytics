type CsvCell = string | number | null;
export type CsvField = [label: string, value: CsvCell, unit?: string];
export type CsvColumn<T> = [label: string, value: (record: T) => CsvCell, unit?: string];

export const csvUsd = (cents: number | null) => (cents === null ? null : cents / 100);

export function csvHeading(label: string, unit?: string) {
    return unit ? `${label} (${unit})` : label;
}

export function csvTable<T>(columns: CsvColumn<T>[], records: T[]) {
    return {
        header: columns.map(([label, , unit]) => csvHeading(label, unit)).join(","),
        rows: records.map((record) => columns.map(([, value]) => value(record))),
    };
}

function csvCell(value: CsvCell, dollars: boolean) {
    if (typeof value === "number") {
        return dollars ? value.toFixed(2) : String(value);
    }
    if (value == null || value === "") {
        return "";
    }
    const safe = /^(\s*[=+@-]|[\t\r\n])/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
}

export function serializeCsv(header: string, rows: CsvCell[][]) {
    const columns = header.split(",");
    const valueIndex = columns.indexOf("Value");
    const unitIndex = columns.indexOf("Unit");
    const records = rows.map((row) =>
        row
            .map((value, index) =>
                csvCell(
                    value,
                    columns[index]?.endsWith(" (USD)") ||
                        (index === valueIndex && row[unitIndex] === "USD"),
                ),
            )
            .join(","),
    );
    return "\uFEFF" + [header, ...records].join("\r\n") + "\r\n";
}

export function downloadCsv(filename: string, header: string, rows: CsvCell[][]) {
    const csv = serializeCsv(header, rows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}
