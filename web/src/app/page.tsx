import { AccountLink } from "./account-link";

// Landing page of the server. It only does something when opened from an account e-mail (?action=verify|reset&token=...).
export default async function Home({ searchParams }: { searchParams: Promise<{ action?: string; token?: string }> }) {
  const { action, token } = await searchParams;
  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: "48px 20px" }}>
      <h1 style={{ margin: "0 0 12px", fontSize: 24 }}>AiNotas</h1>
      {(action === "verify" || action === "reset") && token
        ? <AccountLink action={action} token={token} />
        : <p>Este es el servidor de AiNotas. Abre la app en tu iPhone para entrar con tu cuenta.</p>}
    </main>
  );
}
