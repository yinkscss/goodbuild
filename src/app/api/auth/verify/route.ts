import { NextResponse } from "next/server";

import { verifyBody } from "@/lib/api-schemas";
import { isPartner } from "@/lib/auth/partners";
import { errorResponse, requestDomain, setSessionCookie, takeNonceCookie } from "@/server/auth/http";
import { AuthError } from "@/server/auth/errors";
import { assertMagicLogin, magicAdmin } from "@/server/auth/magic";
import { issueSession, publicUser, signInUser } from "@/server/auth/service";
import { verifySignIn } from "@/server/auth/siwe";
import { readNonceToken } from "@/server/auth/tokens";
import { getDb } from "@/server/db/client";
import { creditPendingForWallet } from "@/server/credits/onchain";
import { syncGoodId } from "@/server/goodid";

/**
 * Verify a signed EIP-4361 message and start a session (AUTH.md Flow 4).
 * The nonce cookie is consumed whether or not verification succeeds.
 */
export async function POST(request: Request) {
  try {
    const parsed = verifyBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new AuthError("message_invalid");
    const body = parsed.data;

    const expectedNonce = await readNonceToken(await takeNonceCookie());
    const { address, chainId } = await verifySignIn({
      message: body.message,
      signature: body.signature as `0x${string}`,
      expectedNonce,
      expectedDomain: await requestDomain(),
    });

    // Email wallets from our Magic app (D22) must also present a DID token for this exact sign-in. A partner's
    // wallet (D234) was made by the partner's Magic app, which our secret key can't look up, so like any external wallet
    // it is proven by the SIWE signature alone. We get no email for it, and the kind only changes labels and fee handling.
    const partner = body.walletKind === "embedded" && isPartner(body.magicApp) ? body.magicApp : null;
    const own = body.walletKind === "embedded" && !partner;
    if (own) assertMagicLogin({ didToken: body.didToken, message: body.message, address });

    const email = own && body.didToken
      ? (await magicAdmin().users.getMetadataByToken(body.didToken)).email ?? undefined
      : undefined;
    const db = await getDb();
    let user = await signInUser(db, { wallet: address, walletKind: partner ?? body.walletKind, email, attestation: body.attestation, signupReferral: body.signupReferral });
    // A partner's wallet is often already face-verified with GoodDollar (D234): read that from Celo now, so the
    // person shows as verified straight away instead of after pressing Verify. Never blocks sign-in.
    if (partner && !user.verifiedAt) {
      const verified = await Promise.race([syncGoodId(db, user), new Promise<false>((r) => setTimeout(() => r(false), 5000))]).catch(() => false);
      if (verified) user = { ...user, verifiedAt: user.verifiedAt ?? new Date() };
    }
    // Credits redeemed on-chain before this wallet had an account land now. Never blocks sign-in.
    await creditPendingForWallet(db, user.wallet).catch((e) => console.error("[credits] pending credit failed", e));
    await setSessionCookie(await issueSession(db, user, chainId));
    return NextResponse.json({ user: publicUser(user) });
  } catch (error) {
    return errorResponse(error);
  }
}
