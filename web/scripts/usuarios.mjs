// Account administration from the command line (there is no admin screen in the app).
// Docker: docker exec -it ainotas node scripts/usuarios.mjs <command>
//   listar                 accounts, verification, authenticator, lock
//   verificar <correo>     mark an account as verified (when the e-mail does not arrive)
//   reset2fa <correo>      remove the authenticator: it is set up again at the next sign-in
//   desbloquear <correo>   remove a lock after too many failed attempts
//   clave <correo>         new random password (shown once); closes every session of that account
//   borrar <correo>        deletes the account and ALL its recordings and audio files
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DATA = process.env.DATA_DIR || "/data";
const file = join(DATA, "app.db");
if (!existsSync(file)) { console.error(`No database in ${DATA}`); process.exit(1); }
const db = new DatabaseSync(file);
db.exec("pragma foreign_keys = on; pragma busy_timeout = 5000;");
const [cmd, arg] = process.argv.slice(2);
const find = () => {
  const u = arg && db.prepare("select * from users where email = ?").get(arg.trim().toLowerCase());
  if (!u) { console.error("Account not found."); process.exit(1); }
  return u;
};

switch (cmd) {
  case "listar":
    for (const u of db.prepare("select u.*, (select count(*) from recordings r where r.user_id = u.id) n from users u order by created_at").all())
      console.log(`${u.email}  verificada=${u.verified ? "sí" : "no"}  autenticador=${u.totp_enabled ? "sí" : "no"}  grabaciones=${u.n}${u.locked_until && u.locked_until > new Date().toISOString() ? "  BLOQUEADA hasta " + u.locked_until : ""}${u.disabled ? "  DESACTIVADA" : ""}`);
    break;
  case "verificar": { const u = find(); db.prepare("update users set verified = 1, verify_hash = null where id = ?").run(u.id); console.log("Verified."); break; }
  case "reset2fa": { const u = find(); db.prepare("update users set totp_enabled = 0, totp_secret = null, totp_step = 0 where id = ?").run(u.id); db.prepare("delete from sessions where user_id = ?").run(u.id); console.log("Authenticator removed; sessions closed."); break; }
  case "desbloquear": { const u = find(); db.prepare("update users set failed_count = 0, locked_until = null where id = ?").run(u.id); console.log("Unlocked."); break; }
  case "clave": {
    const u = find(), pw = randomBytes(12).toString("base64url"), salt = randomBytes(16);
    db.prepare("update users set password_hash = ?, failed_count = 0, locked_until = null where id = ?").run(`scrypt$${salt.toString("hex")}$${scryptSync(pw, salt, 64).toString("hex")}`, u.id);
    db.prepare("delete from sessions where user_id = ?").run(u.id);
    console.log(`New password for ${u.email} (shown once): ${pw}`);
    break;
  }
  case "borrar": {
    const u = find();
    const recs = db.prepare("select id, audio_path from recordings where user_id = ?").all(u.id);
    db.exec("begin immediate");
    for (const r of recs) {
      db.prepare("delete from segments_fts where rowid in (select rowid from transcript_segments where recording_id = ?)").run(r.id);
      db.prepare("delete from jobs where recording_id = ?").run(r.id);
    }
    db.prepare("delete from settings where key like ?").run(`u.${u.id}.%`);
    db.prepare("delete from users where id = ?").run(u.id); // cascades to sessions, recordings and everything below
    db.exec("commit");
    for (const r of recs) if (r.audio_path) rmSync(r.audio_path, { force: true });
    console.log(`Deleted ${u.email} and ${recs.length} recordings.`);
    break;
  }
  default: console.log("Commands: listar | verificar <correo> | reset2fa <correo> | desbloquear <correo> | clave <correo> | borrar <correo>");
}
