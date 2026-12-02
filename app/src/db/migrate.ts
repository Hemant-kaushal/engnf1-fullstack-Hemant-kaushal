import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { pool } from "../lib/db";

async function migrate() {
  const schemaPath = path.resolve(process.cwd(), "src/db/schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");
  console.log("Running schema migration against PostgreSQL...");
  await pool.query(sql);
  console.log("Schema migration completed successfully.");
}

migrate()
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
