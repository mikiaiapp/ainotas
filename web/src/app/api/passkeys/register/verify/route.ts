import { verifyRegistrationResponse } from "@simplewebauthn/server";
import { z } from "zod";
import { body, HttpError, route } from "@/lib/core";
import { get, nowIso, run } from "@/lib/db";
import { cleanName, rp, takeChallengeByValue } from "@/lib/passkeys";

export const POST = route(async (req, _p, user) => {
  const { name, response } = await body(req, z.object({ name: z.string().max(80).default("Dispositivo"), response: z.any() }));
  let challenge = "";
  try { challenge = JSON.parse(Buffer.from(response.response.clientDataJSON, "base64url").toString()).challenge; } catch { /* handled below */ }
  if (!challenge || !takeChallengeByValue(challenge, user.id)) throw new HttpError(400, "El reto ha caducado. Inténtalo de nuevo.");
  const { id, origin } = rp();
  let info;
  try {
    info = (await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: id, requireUserVerification: true })).registrationInfo;
  } catch { throw new HttpError(400, "No se pudo verificar la clave de acceso."); }
  if (!info) throw new HttpError(400, "No se pudo verificar la clave de acceso.");
  const c = info.credential;
  if (get("select 1 from passkeys where id = ?", c.id)) throw new HttpError(409, "Esta clave ya está registrada.");
  run("insert into passkeys (id, user_id, public_key, counter, transports, device_type, backed_up, name, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    c.id, user.id, Buffer.from(c.publicKey).toString("base64url"), c.counter, JSON.stringify(c.transports ?? []), info.credentialDeviceType, +info.credentialBackedUp, cleanName(name), nowIso());
  return { ok: true };
});
