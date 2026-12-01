import CustomerInvoiceContract from "@/components/invoices/customer-invoice-contract";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Review & sign your contract",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function InvoiceContractPage(props: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await props.params;
  return <CustomerInvoiceContract token={token} />;
}
