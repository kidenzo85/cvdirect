import { PaymentResultView } from "@/components/payment/payment-result-view";

export const dynamic = "force-dynamic";

export default async function PaymentErrorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const tx = typeof sp.tx === "string" ? sp.tx : "";
  const transactionRef = typeof sp.transaction_ref === "string" ? sp.transaction_ref : "";
  const reason = typeof sp.reason === "string" ? sp.reason : "";
  return <PaymentResultView variant="error" tx={tx} transactionRef={transactionRef} reason={reason} />;
}
