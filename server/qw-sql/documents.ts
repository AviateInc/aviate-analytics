import sql from "mssql";
import type { PoolClient } from "pg";

const pageSize = 500;
const datasets = ["document_headers", "document_items"] as const;
type Dataset = (typeof datasets)[number];
type DocumentRow = { id: string; [column: string]: string | boolean | null };
type ReadPage = (dataset: Dataset, afterId: string | null) => Promise<DocumentRow[]>;

export function sqlDocumentReader(source: sql.ConnectionPool, schema: string): ReadPage {
    const namespace = `[${schema.replaceAll("]", "]]")}]`;
    const headers = `${namespace}.[DocumentHeaders]`;
    const items = `${namespace}.[DocumentItems]`;
    const queries = {
        document_headers: `SELECT TOP (@pageSize)
      CONVERT(varchar(20), h.[ID]) AS id, h.[DocNo] AS doc_no,
      h.[DocType] AS doc_type, h.[DocStatus] AS doc_status,
      CONVERT(char(10), h.[DocDate], 23) AS doc_date,
      CONVERT(char(10), h.[Created], 23) AS created_date,
      CONVERT(char(10), h.[ExpirationDate], 23) AS expiration_date,
      CONVERT(varchar(33), h.[LastModified], 126) AS last_modified,
      h.[SalesRep] AS sales_rep, h.[SoldToCompany] AS sold_to_company,
      h.[PreparedBy] AS prepared_by, h.[SoldToContact] AS sold_to_contact,
      h.[ProjectNo] AS project_no, h.[RevisionMasterDocNo] AS revision_master_doc_no,
      h.[Superceeded] AS superseded,
      CONVERT(varchar(80), CAST(h.[GrandTotal] AS decimal(38,8))) AS grand_total,
      CONVERT(varchar(80), CAST(h.[SubTotal] AS decimal(38,8))) AS subtotal,
      CONVERT(varchar(80), CAST(h.[TotalTax] AS decimal(38,8))) AS total_tax,
      CONVERT(varchar(80), CAST(h.[ProfitAmount] AS decimal(38,8))) AS profit_amount
    FROM ${headers} AS h
    WHERE (@afterId IS NULL OR h.[ID] > @afterId)
    ORDER BY h.[ID] OPTION (RECOMPILE);`,
        document_items: `SELECT TOP (@pageSize)
      CONVERT(varchar(20), i.[ID]) AS id, CONVERT(varchar(20), i.[DocID]) AS doc_id,
      i.[ItemType] AS item_type, i.[ManufacturerPartNumber] AS manufacturer_part_number,
      CONVERT(varchar(80), CAST(i.[QtyTotal] AS decimal(38,8))) AS quantity,
      CONVERT(varchar(80), CAST(i.[UnitPrice] AS decimal(38,8))) AS unit_price,
      CONVERT(varchar(80), CAST(i.[ExtendedPrice] AS decimal(38,8))) AS extended_price
    FROM ${items} AS i
    INNER JOIN ${headers} AS h ON h.[ID] = i.[DocID]
    WHERE (@afterId IS NULL OR i.[ID] > @afterId)
    ORDER BY i.[ID] OPTION (RECOMPILE);`,
    };

    return async (dataset, afterId) => {
        const result = await source
            .request()
            .input("pageSize", sql.Int, pageSize)
            .input("afterId", sql.BigInt, afterId)
            .query<DocumentRow>(queries[dataset]);
        return result.recordset;
    };
}

const createTables = `
  CREATE SCHEMA IF NOT EXISTS quote_werks;
  CREATE TABLE IF NOT EXISTS quote_werks.document_headers (
    id bigint PRIMARY KEY,
    doc_no text,
    doc_type text,
    doc_status text,
    doc_date date,
    last_modified timestamp,
    sales_rep text,
    sold_to_company text,
    project_no text,
    revision_master_doc_no text,
    superseded boolean,
    grand_total numeric,
    profit_amount numeric
  );
  DO $migration$
  BEGIN
    IF (SELECT count(*) FROM pg_attribute
      WHERE attrelid = 'quote_werks.document_headers'::regclass AND NOT attisdropped
        AND attname IN ('created_date', 'expiration_date', 'prepared_by', 'sold_to_contact', 'subtotal', 'total_tax')) < 6 THEN
      ALTER TABLE quote_werks.document_headers
        ADD COLUMN IF NOT EXISTS created_date date,
        ADD COLUMN IF NOT EXISTS expiration_date date,
        ADD COLUMN IF NOT EXISTS prepared_by text,
        ADD COLUMN IF NOT EXISTS sold_to_contact text,
        ADD COLUMN IF NOT EXISTS subtotal numeric,
        ADD COLUMN IF NOT EXISTS total_tax numeric;
    END IF;
  END
  $migration$;
  CREATE TABLE IF NOT EXISTS quote_werks.import_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    imported_at timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS quote_werks.document_items (
    id bigint PRIMARY KEY,
    doc_id bigint NOT NULL REFERENCES quote_werks.document_headers(id),
    item_type text,
    manufacturer_part_number text,
    quantity numeric,
    unit_price numeric,
    extended_price numeric
  );
  CREATE INDEX IF NOT EXISTS document_items_doc_id_idx ON quote_werks.document_items(doc_id);
`;

export class SourceReadError extends Error {
    constructor(
        readonly dataset: Dataset,
        cause: unknown,
    ) {
        super("QuoteWerks document query failed.", { cause });
    }
}

export async function refreshDocumentTables(destination: PoolClient, readPage: ReadPage) {
    await destination.query("BEGIN");
    try {
        // Serialize full refreshes before either one starts reading the source.
        await destination.query(
            "SELECT pg_advisory_xact_lock(hashtext('aviate:quote_werks:documents'))",
        );
        await destination.query(createTables);
        await destination.query(
            "DELETE FROM quote_werks.document_items; DELETE FROM quote_werks.document_headers;",
        );

        const counts = { document_headers: 0, document_items: 0 };
        for (const dataset of datasets) {
            let afterId: string | null = null;
            for (;;) {
                const rows: DocumentRow[] = await readPage(dataset, afterId).catch((error) => {
                    throw new SourceReadError(dataset, error);
                });
                if (rows.length === 0) {
                    break;
                }

                // Dataset identifiers come from the fixed list above. Send row values as a parameter.
                const table = `quote_werks.${dataset}`;
                const inserted = await destination.query(
                    `INSERT INTO ${table}
          SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,
                    [JSON.stringify(rows)],
                );
                counts[dataset] += inserted.rowCount ?? 0;
                afterId = rows[rows.length - 1].id;
            }
        }

        await destination.query(`INSERT INTO quote_werks.import_state (imported_at) VALUES (clock_timestamp())
      ON CONFLICT (singleton) DO UPDATE SET imported_at = EXCLUDED.imported_at`);
        await destination.query("COMMIT");
        return counts;
    } catch (error) {
        await destination.query("ROLLBACK");
        throw error;
    }
}
