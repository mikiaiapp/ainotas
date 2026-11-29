// Account configuration (closed sign-up). The server refuses to start without these three values.
// ALLOWED_EMAILS: comma separated list of the only addresses that can create an account. The FIRST one is the owner
// (the only account that edits the provider keys and the household default). JWT_SECRET signs the short-lived login tickets.
export const allowedEmails = (): string[] =>
  (process.env.ALLOWED_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
export const appUrl = () => (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
export const jwtSecret = () => process.env.JWT_SECRET ?? "";
export const appName = () => process.env.APP_NAME || "AiNotas";

export function assertConfig() {
  const missing = [
    !allowedEmails().length && "ALLOWED_EMAILS",
    !appUrl() && "APP_URL",
    jwtSecret().length < 16 && "JWT_SECRET (at least 16 characters)",
  ].filter(Boolean);
  if (missing.length) throw new Error(`[ainotas] Missing required settings: ${missing.join(", ")}. The server will not start without them.`);
}

export const isAllowed = (email: string) => allowedEmails().includes(email.trim().toLowerCase());
export const isOwner = (email: string) => allowedEmails()[0] === email.trim().toLowerCase();
export const validEmail = (e: string) => e.length <= 120 && /^[^\s@<>()\[\]\\,;:"]+@([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/.test(e);
