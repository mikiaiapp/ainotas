import { generateRegistrationOptions } from "@simplewebauthn/server";
import { route } from "@/lib/core";
import { all } from "@/lib/db";
import { rp, rpName, saveChallenge, userHandle } from "@/lib/passkeys";

// The stable user handle makes registering again on the same device replace the key in the keychain instead of adding another.
export const POST = route(async (_req, _p, user) => {
  const { id } = rp();
  const mine = all<{ id: string; transports: string | null }>("select id, transports from passkeys where user_id = ?", user.id);
  const options = await generateRegistrationOptions({
    rpName: rpName(), rpID: id, userName: user.email, userID: userHandle(user.id), attestationType: "none",
    excludeCredentials: mine.map((k) => ({ id: k.id, transports: k.transports ? JSON.parse(k.transports) : undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  return { ...options, challengeId: saveChallenge("register", options.challenge, user.id) };
});
