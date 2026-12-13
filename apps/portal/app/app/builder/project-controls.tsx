import type { ContractProject } from "@prisma/client";
import PendingSubmitButton from "@/components/forms/pending-submit-button";
import {
  changeOrderStatusOptions,
  contractProjectStatusOptions,
  formatChangeOrderStatusLabel,
  formatContractProjectStatusLabel,
  formatPaymentMilestoneStatusLabel,
  paymentMilestoneStatusOptions,
} from "@/lib/contract-projects";
import {
  saveBuyerProjectCustomerUpdate,
  saveContractProject,
  startContractProject,
} from "./actions";
import styles from "./project-controls.module.css";

type ProjectContract = Pick<
  ContractProject,
  | "id"
  | "orgId"
  | "contractStatus"
  | "changeOrderStatus"
  | "paymentStatus"
  | "contractDocumentUrl"
  | "contractDocumentLabel"
  | "depositDueCents"
>;

type Props = {
  project: {
    id: string;
    orgId: string;
    buyerNextStep: string | null;
    publicNotes: string | null;
    contractProject: ProjectContract | null;
  };
  saved?: string | string[];
  error?: string | string[];
};

export default function BuyerProjectControls({ project, saved, error }: Props) {
  const returnTo = `/app/builder/projects/${encodeURIComponent(project.id)}`;
  const contract = project.contractProject?.orgId === project.orgId
    ? project.contractProject
    : null;
  const unavailableContract = Boolean(project.contractProject && !contract);
  const savedMessage = saved === "contract-started"
    ? "Contract project opened."
    : saved === "contract"
      ? "Contract details saved."
      : saved === "customer-update"
        ? "Customer update saved in the project room."
        : null;
  const errorMessage = error === "contract-start"
    ? "The contract could not be opened. Refresh this project and try again."
    : error === "contract-save"
      ? "The contract could not be saved. Check the document link and deposit amount, then try again."
      : error === "customer-update"
        ? "The customer update could not be saved. Refresh this project and try again."
        : null;

  return (
    <>
      {savedMessage ? <p role="status" className="form-status">{savedMessage}</p> : null}
      {errorMessage ? <p role="alert" className="form-status error">{errorMessage}</p> : null}

      <section className={`card ${styles.panel}`} id="contract-project">
        <h2>Contract and payments</h2>
        {unavailableContract ? (
          <p role="alert">Contract details are unavailable. Ask your workspace administrator to check this project.</p>
        ) : contract ? (
          <>
            <dl className="journey-contact">
              <div><dt>Contract</dt><dd>{formatContractProjectStatusLabel(contract.contractStatus)}</dd></div>
              <div><dt>Payment</dt><dd>{formatPaymentMilestoneStatusLabel(contract.paymentStatus)}</dd></div>
              <div><dt>Change orders</dt><dd>{formatChangeOrderStatusLabel(contract.changeOrderStatus)}</dd></div>
              <div>
                <dt>Deposit due</dt>
                <dd>{contract.depositDueCents === null ? "Not recorded" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(contract.depositDueCents / 100)}</dd>
              </div>
            </dl>
            {contract.contractDocumentUrl ? (
              <a href={contract.contractDocumentUrl} target="_blank" rel="noreferrer">
                {contract.contractDocumentLabel || "Open contract document"}
              </a>
            ) : <p className="muted">No contract document attached.</p>}
            <details className={styles.editor} open={error === "contract-save"}>
              <summary>Edit contract details</summary>
              <form action={saveContractProject} className={`auth-form ${styles.form}`}>
                <input type="hidden" name="orgId" value={project.orgId} />
                <input type="hidden" name="contractProjectId" value={contract.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <div className={styles.fields}>
                  <label>Contract status
                    <select name="contractStatus" defaultValue={contract.contractStatus}>
                      {contractProjectStatusOptions.map(status => <option key={status} value={status}>{formatContractProjectStatusLabel(status)}</option>)}
                    </select>
                  </label>
                  <label>Payment status
                    <select name="paymentStatus" defaultValue={contract.paymentStatus}>
                      {paymentMilestoneStatusOptions.map(status => <option key={status} value={status}>{formatPaymentMilestoneStatusLabel(status)}</option>)}
                    </select>
                  </label>
                  <label>Change order status
                    <select name="changeOrderStatus" defaultValue={contract.changeOrderStatus}>
                      {changeOrderStatusOptions.map(status => <option key={status} value={status}>{formatChangeOrderStatusLabel(status)}</option>)}
                    </select>
                  </label>
                  <label>Contract document link
                    <input name="contractDocumentUrl" type="url" maxLength={2048} defaultValue={contract.contractDocumentUrl || ""} placeholder="https://..." />
                  </label>
                  <label>Document label
                    <input name="contractDocumentLabel" maxLength={120} defaultValue={contract.contractDocumentLabel || ""} placeholder="Signed contract" />
                  </label>
                  <label>Deposit due
                    <input name="depositDueDollars" type="text" inputMode="decimal" defaultValue={contract.depositDueCents === null ? "" : String(contract.depositDueCents / 100)} placeholder="$5,000" />
                  </label>
                </div>
                <PendingSubmitButton pendingLabel="Saving contract…">Save contract</PendingSubmitButton>
              </form>
            </details>
          </>
        ) : (
          <>
            <p className="muted">Start a contract when this buyer is ready for paperwork. Their home selection and project details stay attached.</p>
            <form action={startContractProject}>
              <input type="hidden" name="orgId" value={project.orgId} />
              <input type="hidden" name="buyerProjectId" value={project.id} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <PendingSubmitButton pendingLabel="Opening contract…">Start contract</PendingSubmitButton>
            </form>
          </>
        )}
      </section>

      <section className={`card ${styles.panel}`} id="customer-update">
        <h2>Customer next step</h2>
        <p className="muted">These details appear in the buyer’s private project room.</p>
        <form action={saveBuyerProjectCustomerUpdate} className={`auth-form ${styles.form}`}>
          <input type="hidden" name="orgId" value={project.orgId} />
          <input type="hidden" name="buyerProjectId" value={project.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <label>What should the buyer do or expect next?
            <textarea name="buyerNextStep" rows={2} maxLength={700} defaultValue={project.buyerNextStep || ""} />
          </label>
          <label>Latest customer update
            <textarea name="publicNotes" rows={3} maxLength={1200} defaultValue={project.publicNotes || ""} />
          </label>
          <PendingSubmitButton pendingLabel="Saving customer update…">Save customer update</PendingSubmitButton>
        </form>
      </section>
    </>
  );
}
