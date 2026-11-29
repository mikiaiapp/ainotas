"use client";
// Pages behind the links of the account e-mails: activate the account, or choose a new password.
import { useEffect, useRef, useState } from "react";

const box = { padding: "12px 14px", borderRadius: 12, border: "1px solid #cbd5e1", font: "inherit", width: "100%", boxSizing: "border-box" as const, marginBottom: 12 };

async function post(path: string, data: object): Promise<string | null> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    return r.ok ? null : ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "No se pudo completar.";
  } catch { return "No se pudo conectar con el servidor."; }
}

export function AccountLink({ action, token }: { action: "verify" | "reset"; token: string }) {
  const [state, setState] = useState<"working" | "ok" | "error">(action === "verify" ? "working" : "working");
  const [msg, setMsg] = useState("");
  const [password, setPassword] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (action !== "verify" || started.current) return;
    started.current = true; // the token is single use: only one request even in development
    void post("/api/auth/verify", { token }).then((e) => { setMsg(e ?? ""); setState(e ? "error" : "ok"); });
  }, [action, token]);

  if (action === "verify") {
    if (state === "working") return <p>Activando tu cuenta…</p>;
    return state === "ok"
      ? <p>Cuenta activada. Vuelve a la app de AiNotas y entra con tu correo y tu contraseña.</p>
      : <p role="alert" style={{ color: "#b91c1c" }}>{msg}. Pide un enlace nuevo desde la app.</p>;
  }
  if (state === "ok") return <p>Contraseña cambiada. Vuelve a la app de AiNotas y entra con la nueva.</p>;
  return (
    <form onSubmit={async (e) => { e.preventDefault(); const err = await post("/api/auth/reset", { token, password }); setMsg(err ?? ""); setState(err ? "error" : "ok"); }}>
      <p>Elige una contraseña nueva (mínimo 10 caracteres).</p>
      <input style={box} type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Contraseña nueva" />
      {state === "error" ? <p role="alert" style={{ color: "#b91c1c" }}>{msg}</p> : null}
      <button type="submit" style={{ ...box, background: "#2563eb", color: "#fff", border: "none", fontWeight: 600 }}>Cambiar contraseña</button>
    </form>
  );
}
