import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readSqlConfig } from "../server/qw-sql/config";

const example = {
    QW_SQL_HOST: "example.internal",
    QW_SQL_DATABASE: "qw-test",
    QW_SQL_USER: "read-only-test",
    QW_SQL_PASSWORD: "not-a-real-password",
};

test("SQL connection uses TLS with certificate validation and read-only intent", () => {
    const cfg = readSqlConfig(example);
    assert.equal(cfg.port, 1433);
    assert.equal(cfg.options?.encrypt, true);
    assert.equal(cfg.options?.trustServerCertificate, false);
    assert.equal(cfg.options?.readOnlyIntent, true);
    assert.equal(cfg.pool?.max, 1);
});
test("named instance and explicit port are mutually exclusive", () => {
    assert.throws(
        () => readSqlConfig({ ...example, QW_SQL_PORT: "1433", QW_SQL_INSTANCE: "QW" }),
        /QW_SQL_PORT/,
    );
    assert.equal(readSqlConfig({ ...example, QW_SQL_INSTANCE: "QW" }).options?.instanceName, "QW");
    assert.equal(readSqlConfig({ ...example, QW_SQL_INSTANCE: "QW" }).port, undefined);
});
test("missing credentials fail without echoing secrets", () => {
    assert.throws(
        () => readSqlConfig({ ...example, QW_SQL_HOST: undefined }),
        (error) =>
            error instanceof Error &&
            /QW_SQL_HOST/.test(error.message) &&
            !error.message.includes(example.QW_SQL_PASSWORD),
    );
});

test("an alternate certificate identity requires an explicit trust anchor", () => {
    assert.throws(
        () => readSqlConfig({ ...example, QW_SQL_CERTIFICATE_NAME: "expected-certificate-name" }),
        /QW_SQL_CERTIFICATE_NAME/,
    );
});
