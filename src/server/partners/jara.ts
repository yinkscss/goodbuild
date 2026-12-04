/**
 * Jara (usejara.xyz, github.com/Calebux/jara): airtime, data and power bills paid in G$. Interface only (D197): the
 * client is written once Jara's partner API exists (the Jara PR is tracked separately). Hidden unless JARA_PARTNER=on.
 */
export interface JaraAirtimeQuote {
  network: "mtn" | "airtel" | "glo" | "9mobile";
  phone: string;
  naira: number;
  gdAmount: string;
  payTo: string;
  quoteId: string;
  expiresAt: string;
}

export interface JaraClient {
  quoteAirtime(input: { network: JaraAirtimeQuote["network"]; phone: string; naira: number; wallet: string }): Promise<JaraAirtimeQuote>;
  confirm(input: { quoteId: string; txHash: string }): Promise<{ status: "pending" | "delivered" | "failed" }>;
}

export const jaraEnabled = (env: Record<string, string | undefined> = process.env) => env.JARA_PARTNER?.trim() === "on";
