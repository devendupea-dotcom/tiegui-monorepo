import { requireInternalUser } from "@/lib/session";
import { endeavorPortalOrgId } from "@/lib/endeavor-portal";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import TieGuiBrand from "@/components/tiegui-brand";
import PracticeThread from "./practice-thread";
import styles from "./demo.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Contractor demo | TieGui",
  robots: { index: false, follow: false },
};

export default async function ContractorDemo() {
  await requireInternalUser("/contractor-demo");
  const orgId = endeavorPortalOrgId();
  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <TieGuiBrand compact />
          <span>Contractor demo</span>
        </header>
        <PracticeThread />
        <footer className={styles.footer}>
          <span>
            Simulation only. No texts, appointments or customer records leave
            this page.
          </span>
          {orgId && (
            <a
              href={buildWorkspaceHref("/app/builder/workboard?view=demo", {
                orgId,
                mobile: false,
              })}
            >
              Open Endeavor demo projects →
            </a>
          )}
        </footer>
      </div>
    </main>
  );
}
