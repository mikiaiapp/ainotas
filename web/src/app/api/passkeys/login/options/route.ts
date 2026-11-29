import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { limit, publicRoute } from "@/lib/core";
import { rp, saveChallenge } from "@/lib/passkeys";

// Discoverable credentials: no list of keys, so the device offers the ones it has for this domain.
export const POST = publicRoute(async (req) => {
  limit(req, "pklogin", 30, 60_000);
  const options = await generateAuthenticationOptions({ rpID: rp().id, userVerification: "required" });
  return { options, challengeId: saveChallenge("login", options.challenge, null) };
});
