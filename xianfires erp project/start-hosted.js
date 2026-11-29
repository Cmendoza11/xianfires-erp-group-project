// Entry file for hosts without a terminal (Hostinger Web Apps): create/upgrade the tables (safe to repeat),
// make the first administrator from ADMIN_EMAIL/ADMIN_PASSWORD if it is missing, then start the server.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const cwd = dirname(fileURLToPath(import.meta.url));
const run = (args) => execFileSync(process.execPath, args, { cwd, stdio: "inherit", env: process.env });

if (!process.env.SESSION_SECRET?.trim()) {
  console.error("Set SESSION_SECRET before starting the hosted app.");
  process.exit(1);
}

try {
  run(["migrate.js", "--existing-db"]);
} catch {
  console.error("❌ Could not prepare the database. Check DB_HOST, DB_NAME, DB_USER and DB_PASSWORD.");
  process.exit(1);
}

const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
if (ADMIN_PASSWORD) {
  const email = ADMIN_EMAIL?.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || ADMIN_PASSWORD.length < 8) {
    console.error("Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD of at least 8 characters.");
    process.exit(1);
  }

  try {
    const { AdminUser } = await import("./models/index.js");
    const [admin, created] = await AdminUser.findOrCreate({
      where: { email },
      paranoid: false,
      defaults: {
        full_name: ADMIN_NAME?.trim() || "Administrator",
        password: await bcrypt.hash(ADMIN_PASSWORD, 10)
      }
    });
    if (admin.deleted_at || !admin.status || admin.role !== "admin") {
      console.error("ADMIN_EMAIL belongs to an account that cannot serve as the bootstrap administrator.");
      process.exit(1);
    }
    if (created) console.log("Initial administrator created.");
  } catch (error) {
    console.error("Could not initialize the administrator.", error.name);
    process.exit(1);
  }
}

await import("./index.js");
