import sql from "mssql";
import { readSqlConfig } from "./config";

// Catalog metadata only. No quote records, stored procedures, writes or DDL.
const query = `SELECT s.name AS schemaName, t.name AS tableName,
  c.name AS columnName, ty.name AS dataType, c.max_length AS maxLength,
  c.precision, c.scale, c.is_nullable AS isNullable
FROM sys.tables AS t
INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
INNER JOIN sys.columns AS c ON c.object_id = t.object_id
INNER JOIN sys.types AS ty ON ty.user_type_id = c.user_type_id
WHERE t.name IN (N'DocumentHeaders', N'DocumentItems')
ORDER BY s.name, t.name, c.column_id;`;

let pool: sql.ConnectionPool | undefined;
try {
    const config = readSqlConfig(process.env);
    pool = new sql.ConnectionPool(config);
    pool.on("error", () => {
        console.error("QuoteWerks SQL connection pool error.");
    });
    await pool.connect();
    const result = await pool.request().query(query);
    if (result.recordset.length === 0) {
        console.error(
            "No QuoteWerks document table metadata was visible. Check database name, table names and granted permissions.",
        );
        process.exitCode = 1;
    } else {
        console.table(result.recordset);
        console.log(
            `Discovered ${result.recordset.length} column definitions. No business records were read.`,
        );
    }
} catch (error) {
    // Do not emit connection strings, credentials or raw driver error messages.
    if (
        error instanceof Error &&
        error.message.startsWith("Invalid or missing QuoteWerks SQL configuration:")
    ) {
        console.error(error.message);
    } else {
        console.error(
            "QuoteWerks SQL discovery failed. Verify network access, the dedicated read-only login, database name and trusted server certificate.",
        );
    }
    process.exitCode = 1;
} finally {
    if (pool) {
        await pool.close();
    }
}
