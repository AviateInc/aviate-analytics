import { X509Certificate } from "node:crypto";
import type { config } from "mssql";
import { z } from "zod";

// SQL authentication for discovery and ingestion. Secrets are never printed.
const optionalString = z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().trim().min(1).optional(),
);

const settings = z
    .object({
        QW_SQL_HOST: z.string().trim().min(1),
        QW_SQL_DATABASE: z.string().trim().min(1),
        QW_SQL_USER: z.string().trim().min(1),
        QW_SQL_PASSWORD: z.string().min(1),
        QW_SQL_PORT: z.preprocess(
            (v) => (v === "" || v === undefined ? undefined : v),
            z.coerce.number().int().min(1).max(65535).optional(),
        ),
        QW_SQL_INSTANCE: optionalString,
        QW_SQL_CA_CERTIFICATE: optionalString,
        QW_SQL_CERTIFICATE_NAME: optionalString,
    })
    .refine((v) => !(v.QW_SQL_PORT && v.QW_SQL_INSTANCE), {
        message: "Specify either a port or a named instance, not both",
        path: ["QW_SQL_PORT"],
    })
    .refine((v) => !v.QW_SQL_CERTIFICATE_NAME || !!v.QW_SQL_CA_CERTIFICATE, {
        message: "An alternate certificate name requires an explicitly trusted certificate",
        path: ["QW_SQL_CERTIFICATE_NAME"],
    });

export function readSqlConfig(env: Record<string, string | undefined>): config {
    const parsed = settings.safeParse(env);

    if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
        throw new Error(`Invalid or missing QuoteWerks SQL configuration: ${fields.join(", ")}`);
    }

    const s = parsed.data;
    let ca: string | undefined;

    if (s.QW_SQL_CA_CERTIFICATE) {
        try {
            ca = new X509Certificate(Buffer.from(s.QW_SQL_CA_CERTIFICATE, "base64")).toString();
        } catch {
            throw new Error(
                "Invalid or missing QuoteWerks SQL configuration: QW_SQL_CA_CERTIFICATE",
            );
        }
    }
    
    return {
        server: s.QW_SQL_HOST,
        database: s.QW_SQL_DATABASE,
        user: s.QW_SQL_USER,
        password: s.QW_SQL_PASSWORD,
        ...(s.QW_SQL_INSTANCE ? {} : { port: s.QW_SQL_PORT ?? 1433 }),
        connectionTimeout: 10000,
        requestTimeout: 10000,
        pool: { min: 0, max: 1, idleTimeoutMillis: 5000 },
        options: {
            encrypt: true,
            trustServerCertificate: false,
            readOnlyIntent: true,
            ...(s.QW_SQL_INSTANCE ? { instanceName: s.QW_SQL_INSTANCE } : {}),
            ...(ca ? { cryptoCredentialsDetails: { ca } } : {}),
            ...(s.QW_SQL_CERTIFICATE_NAME ? { serverName: s.QW_SQL_CERTIFICATE_NAME } : {}),
            appName: "AviateAnalyticsDiscovery",
        },
    };
}
