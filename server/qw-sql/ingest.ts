import sql from "mssql";
import { pool } from "../../db/client";
import { readSqlConfig } from "./config";
import { refreshDocumentTables, SourceReadError, sqlDocumentReader } from "./documents";

async function ingest() {
    const config = readSqlConfig(process.env);
    const schema = process.env.QW_SQL_SCHEMA?.trim() || "dbo";
    if (schema.length > 128) {
        throw new Error("Invalid or missing QuoteWerks SQL configuration: QW_SQL_SCHEMA");
    }
    if (!process.env.PGHOST || !process.env.PGDATABASE || !process.env.PGUSER) {
        throw new Error("Set PGHOST, PGDATABASE and PGUSER for the PostgreSQL import destination.");
    }

    const source = new sql.ConnectionPool({
        ...config,
        requestTimeout: 60_000,
        options: { ...config.options, appName: "AviateAnalyticsImport" },
    });
    source.on("error", () => console.error("QuoteWerks SQL connection pool error."));
    try {
        await source.connect();
        const destination = await pool.connect();
        try {
            const counts = await refreshDocumentTables(
                destination,
                sqlDocumentReader(source, schema),
            );
            console.log(
                `QuoteWerks import complete. ${counts.document_headers} document headers and ${counts.document_items} line items staged.`,
            );
        } finally {
            destination.release();
        }
    } finally {
        await source.close();
    }
}

try {
    await ingest();
} catch (error) {
    if (error instanceof SourceReadError) {
        console.error(
            `Could not read QuoteWerks ${error.dataset}. Run npm run qw:discover and check the schema, column names and read permissions.`,
        );
    } else if (error instanceof sql.ConnectionError) {
        console.error(
            "Could not connect to QuoteWerks SQL Server. Check the network, read-only login and trusted server certificate.",
        );
    } else if (
        error instanceof Error &&
        (error.message.startsWith("Invalid or missing QuoteWerks SQL configuration:") ||
            error.message.startsWith("Set PGHOST,"))
    ) {
        console.error(error.message);
    } else {
        console.error(
            "Could not stage the QuoteWerks import in PostgreSQL. Check the destination connection, write permissions and document keys.",
        );
    }
    process.exitCode = 1;
} finally {
    await pool.end();
}
