import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, get, newId, nowIso, run } from "./db";
import { startWorker } from "./queue";
import { hashPassword, randomToken } from "./security";
import { setSetting } from "./settings";

export function bootstrap() {
  const users = get<{ c: number }>("select count(*) as c from users")?.c ?? 0;
  if (users === 0) {
    const pw = process.env.ADMIN_PASSWORD;
    if (pw && pw.length >= 10) {
      const name = (process.env.ADMIN_NAME || "admin").slice(0, 40);
      run("insert into users (id, name, password_hash, role, created_at) values (?, ?, ?, 'admin', ?)", newId(), name, hashPassword(pw), nowIso());
      console.log(`[notas] admin account "${name}" created from ADMIN_PASSWORD`);
    } else {
      // First run: whoever can read the logs or the data folder can claim the server.
      const code = randomToken().slice(0, 10);
      setSetting("setup_code", code);
      writeFileSync(join(DATA_DIR, "setup-code.txt"), code + "\n", { mode: 0o600 });
      console.log(`[notas] FIRST RUN. Setup code: ${code}  (also saved in ${join(DATA_DIR, "setup-code.txt")})`);
    }
  } else if (existsSync(join(DATA_DIR, "setup-code.txt"))) {
    rmSync(join(DATA_DIR, "setup-code.txt"), { force: true });
  }
  startWorker();
}
