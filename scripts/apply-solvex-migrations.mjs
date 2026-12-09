import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";

const MODE = process.argv[2];
const CONFIRMATION = "I_AUTHORIZE_SOLVEX_TERMINAL_MYSQL_MIGRATIONS";
const MIGRATIONS = [
  "0004_proof_before_purchase_domain.sql",
  "0005_tenant_role.sql",
];

if (!["--inspect", "--apply"].includes(MODE)) {
  throw new Error("Usage: node scripts/apply-solvex-migrations.mjs --inspect|--apply");
}
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL secret is missing; no database connection was attempted.");
}
if (MODE === "--apply" && process.env.SOLVEX_MIGRATION_CONFIRMATION !== CONFIRMATION) {
  throw new Error("Apply mode requires the explicit workflow confirmation input.");
}

const connection = await mysql.createConnection({
  uri: process.env.DATABASE_URL,
  connectTimeout: 10000,
  multipleStatements: false,
});
let lockHeld = false;

async function tableExists(table) {
  const [rows] = await connection.execute(
    "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1",
    [table],
  );
  return rows.length > 0;
}

async function columnExists(table, column) {
  const [rows] = await connection.execute(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1",
    [table, column],
  );
  return rows.length > 0;
}

function statementsFrom(sql) {
  return sql
    .split(/-->\\s*statement-breakpoint\\s*/i)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

function targetOf(statement) {
  const create = statement.match(/^CREATE\\s+TABLE\\s+`?([a-zA-Z0-9_]+)`?/i);
  if (create) return { kind: "table", table: create[1] };
  const alter = statement.match(/^ALTER\\s+TABLE\\s+`?([a-zA-Z0-9_]+)`?\\s+ADD\\s+COLUMN\\s+`?([a-zA-Z0-9_]+)`?/i);
  if (alter) return { kind: "column", table: alter[1], column: alter[2] };
  throw new Error("Migration contains an unsupported SQL statement; refusing to execute it.");
}

const files = await Promise.all(
  MIGRATIONS.map(async (name) => {
    const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), "utf8");
    return {
      name,
      sql,
      checksum: createHash("sha256").update(sql).digest("hex"),
      statements: statementsFrom(sql),
    };
  }),
);

try {
  const [targetRows] = await connection.query(
    "SELECT DATABASE() AS databaseName, @@hostname AS hostName",
  );
  const target = targetRows[0];
  if (!target?.databaseName || !target?.hostName) {
    throw new Error("DATABASE_URL did not resolve to a selected MySQL database.");
  }

  console.log(JSON.stringify({
    mode: MODE === "--inspect" ? "READ_ONLY_INSPECTION" : "APPLY_ADDITIVE_MIGRATIONS",
    databaseHost: target.hostName,
    databaseName: target.databaseName,
    migrations: MIGRATIONS,
  }));

  if (MODE === "--inspect") {
    for (const migration of files) {
      let present = 0;
      for (const statement of migration.statements) {
        const object = targetOf(statement);
        const exists = object.kind === "table"
          ? await tableExists(object.table)
          : await columnExists(object.table, object.column);
        if (exists) present += 1;
      }
      const state = present === migration.statements.length
        ? "SCHEMA_OBJECTS_PRESENT"
        : present === 0 ? "PENDING" : "PARTIALLY_PRESENT";
      console.log(`${migration.name}: ${state} (${present}/${migration.statements.length} objects)`);
    }
    console.log("Inspection only. No schema or data was changed.");
  } else {
    const [lockRows] = await connection.query(
      "SELECT GET_LOCK('solvex_terminal_schema_migrations', 10) AS acquired",
    );
    if (lockRows[0]?.acquired !== 1) {
      throw new Error("Could not acquire the migration lock; another migration may be running.");
    }
    lockHeld = true;

    await connection.query(`
      CREATE TABLE IF NOT EXISTS solvex_schema_migrations (
        migration_name varchar(160) NOT NULL PRIMARY KEY,
        sha256 char(64) NOT NULL,
        applied_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    for (const migration of files) {
      const [ledgerRows] = await connection.execute(
        "SELECT sha256 FROM solvex_schema_migrations WHERE migration_name = ? LIMIT 1",
        [migration.name],
      );
      if (ledgerRows.length > 0) {
        if (ledgerRows[0].sha256 !== migration.checksum) {
          throw new Error(`Checksum mismatch for previously recorded migration ${migration.name}; refusing to continue.`);
        }
        console.log(`${migration.name}: ALREADY_RECORDED`);
        continue;
      }

      for (const statement of migration.statements) {
        const object = targetOf(statement);
        const exists = object.kind === "table"
          ? await tableExists(object.table)
          : await columnExists(object.table, object.column);
        if (exists) {
          console.log(`${migration.name}: existing ${object.kind} ${object.table}${object.column ? "." + object.column : ""} — skipped`);
          continue;
        }
        await connection.query(statement);
      }

      await connection.execute(
        "INSERT INTO solvex_schema_migrations (migration_name, sha256) VALUES (?, ?)",
        [migration.name, migration.checksum],
      );
      console.log(`${migration.name}: APPLIED`);
    }

    console.log("Migration run completed. No customer records were intentionally modified or deleted.");
  }
} finally {
  if (lockHeld) {
    try {
      await connection.query("SELECT RELEASE_LOCK('solvex_terminal_schema_migrations')");
    } catch {
      // Connection close releases the advisory lock if explicit release fails.
    }
  }
  await connection.end();
}
