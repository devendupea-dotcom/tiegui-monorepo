export const metadata = { robots: { index: false, follow: false } };

export default function RecurringBillingSuccessPage() {
  return (
    <main className="estimate-share-page tracking-page">
      <section className="card estimate-share-card">
        <div className="portal-empty-state tracking-empty-state">
          <h1>Back from checkout</h1>
          <p className="muted">
            If you completed setup, look for a confirmation before retrying.
            For a status update, contact the business that sent your payment link.
          </p>
        </div>
      </section>
    </main>
  );
}
