import { PaymentResultView } from "@/components/payment/payment-result-view";

export const dynamic = "force-dynamic";

export default async function PaymentSuccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const tx = typeof sp.tx === "string" ? sp.tx : "";
  const transactionRef = typeof sp.transaction_ref === "string" ? sp.transaction_ref : "";
  return <PaymentResultView variant="success" tx={tx} transactionRef={transactionRef} reason="" />;
}
