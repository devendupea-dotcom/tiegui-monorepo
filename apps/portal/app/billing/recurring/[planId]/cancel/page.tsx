export const metadata = { robots: { index: false, follow: false } };

export default function RecurringBillingCancelPage() {
  return (
    <main className="estimate-share-page tracking-page">
      <section className="card estimate-share-card">
        <div className="portal-empty-state tracking-empty-state">
          <h1>Checkout canceled</h1>
          <p className="muted">
            To try again, reopen the payment link the business sent you.
            If you already received a confirmation, check it before retrying.
          </p>
        </div>
      </section>
    </main>
  );
}
