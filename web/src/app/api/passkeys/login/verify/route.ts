import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { z } from "zod";
import { body, clientIp, HttpError, publicRoute } from "@/lib/core";
import { allow } from "@/lib/security";
import { byId, startSession } from "@/lib/auth";
import { get, nowIso, run } from "@/lib/db";
import { rp, takeChallenge } from "@/lib/passkeys";

type Key = { id: string; user_id: string; public_key: string; counter: number; transports: string | null };
const no = () => new HttpError(401, "No se pudo entrar con la clave de acceso.");

// Attempts are limited per address (20 in 15 minutes). The device verification (Face ID / fingerprint / PIN) counts as both factors: the answer is a normal session.
export const POST = publicRoute(async (req) => {
  const ip = clientIp(req);
  if (!allow(`pkfail:${ip}`, 20, 900_000)) throw new HttpError(429, "Demasiados intentos. Espera unos minutos.");
  const { challengeId, response } = await body(req, z.object({ challengeId: z.string().max(100), response: z.any() }));
  const ch = takeChallenge(challengeId, "login");
  const fail = (): never => { throw no(); };
  if (!ch) return fail();
  const key = typeof response?.id === "string" ? get<Key>("select * from passkeys where id = ?", response.id) : undefined;
  const user = key ? byId(key.user_id) : undefined;
  if (!key || !user || user.disabled || !user.verified) return fail();
  const { id, origin } = rp();
  try {
    const r = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: id, requireUserVerification: true,
      credential: { id: key.id, publicKey: new Uint8Array(Buffer.from(key.public_key, "base64url")), counter: key.counter, transports: key.transports ? JSON.parse(key.transports) : undefined },
    });
    if (!r.verified) return fail();
    run("update passkeys set counter = ?, last_used = ? where id = ?", r.authenticationInfo.newCounter, nowIso(), key.id);
  } catch { return fail(); }
  return startSession(user);
});
