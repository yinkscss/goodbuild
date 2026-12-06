import { NextResponse } from "next/server";
import { z } from "zod";

import { AIRTIME_MAX, AIRTIME_MIN, gdText, normalisePhone, type AirtimeNetwork, type AirtimeQuote } from "@/lib/airtime";
import { CELO } from "@/lib/cashout/contract";
import { errorResponse, requireSession } from "@/server/auth/http";
import { viemCashoutReader } from "@/server/cashout/one-tap";
import { ngnPerGd } from "@/server/daily-build/price";
import { dailySettings } from "@/server/daily-build/rules";
import { quoteAirtime } from "@/server/partners/jara";
import { getDb } from "@/server/db/client";
import { sponsorPaymentFee, PaymentFeeError } from "@/server/gas-grant/payment-grant";
import { encodeFunctionData, type Address } from "viem";
import { ERC20_ABI } from "@/lib/cashout/contract";
import { airtimeOff, jaraFailure, plain, tooOften } from "../_shared";

const body = z.object({
  phone: z.string().max(30),
  amountNgn: z.number().int().min(AIRTIME_MIN).max(AIRTIME_MAX),
  network: z.enum(["mtn", "airtel", "glo", "9mobile"]).optional(),
});

/** How far above the market a quote may be before we refuse to put it in front of a one-tap payment. */
const MAX_OVERPRICE = 1.5;

/**
 * Price airtime in G$ for the signed-in person (D203). The payer is always the session's wallet, never a client value.
 * Returns only what the wallet needs; the browser pays the G$ contract it already knows, to the `payTo` returned here.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const off = airtimeOff();
    if (off) return off;
    const limited = tooOften(session.user.id, "quote");
    if (limited) return limited;
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return plain("invalid", `Pick an amount from ₦${AIRTIME_MIN.toLocaleString("en-US")}.`, 400);
    const phone = normalisePhone(parsed.data.phone);
    if (!phone) return plain("invalid_phone", "That doesn't look like a Nigerian mobile number.", 422);
    const { amountNgn, network } = parsed.data;
    const wallet = session.user.wallet as `0x${string}`;

    try {
      const order = await quoteAirtime({ phone, amountNgn, payer: wallet, network });
      const gdWei = BigInt(order.gdWei);
      const unsafe =
        order.payer.toLowerCase() !== wallet.toLowerCase() ||
        order.token.toLowerCase() !== CELO.gd.toLowerCase() ||
        !/^0x[0-9a-fA-F]{40}$/.test(order.payTo) ||
        gdWei <= BigInt(0);
      const price = await ngnPerGd(dailySettings());
      const gd = Number(gdWei / BigInt(10) ** BigInt(14)) / 10_000;
      const mispriced = price !== null && gd > (amountNgn / price) * MAX_OVERPRICE;
      if (unsafe || mispriced) {
        console.error("[airtime] refused a quote", { id: order.id, unsafe, mispriced });
        return plain("unavailable", "We couldn't price that airtime. Try again in a moment.", 502);
      }

      const balance = await viemCashoutReader().gdBalance(wallet).catch(() => null);
      if (balance !== null && balance < gdWei) {
        const have = Number(balance / BigInt(10) ** BigInt(14)) / 10_000;
        return plain("not_enough_gd", `You need about ${gdText(gd)} for this airtime; you have ${gdText(have)}.`, 422, { needGd: gd, haveGd: have, missingGd: Math.max(0, gd - have) });
      }

      const tx = {
        to: CELO.gd as Address,
        data: encodeFunctionData({ abi: ERC20_ABI, functionName: "transfer", args: [order.payTo as Address, gdWei] }),
      };
      await sponsorPaymentFee(await getDb(), { id: session.user.id, wallet }, "airtime", order.id, tx);

      const quote: AirtimeQuote = { id: order.id, network: order.network as AirtimeNetwork, phone: order.phone, amountNgn: order.amountNgn, gd: order.gd, gdWei: order.gdWei, payTo: order.payTo, expiresAt: order.expiresAt };
      return NextResponse.json({ quote }, { status: 201, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof PaymentFeeError) return plain(error.code, error.message, error.status);
      return jaraFailure(error) ?? errorResponse(error);
    }
  } catch (error) {
    return errorResponse(error);
  }
}
