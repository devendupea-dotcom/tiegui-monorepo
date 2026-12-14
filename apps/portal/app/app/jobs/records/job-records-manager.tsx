"use client";

import {
  JOB_RECORDS_PAGE_SIZE,
  JOB_RECORDS_SEARCH_LIMIT,
} from "@/lib/job-records-pagination";
import { useDeferredValue, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatEstimateCurrency } from "@/lib/estimates";
import {
  computeJobLineTotal,
  createEmptyJobLabor,
  createEmptyJobMaterial,
  createEmptyJobMeasurement,
  jobStatusOptions,
  type JobDetail,
  type JobEstimateSummary,
  type JobLaborRow,
  type JobListItem,
  type JobMaterialRow,
  type JobMeasurementRow,
} from "@/lib/job-records";
import type { MaterialListItem } from "@/lib/materials";
import NewJobDialog from "./new-job-dialog";

type JobRecordsManagerProps = {
  orgId: string;
  orgName: string;
  scopeLinks: boolean;
  homebuilder: boolean;
  canManage: boolean;
};

type JobsPagination = { page: number; pageCount: number; total: number };

type JobsResponse = {
  ok?: boolean;
  jobs?: JobListItem[];
  pagination?: JobsPagination;
  error?: string;
} | null;

type JobResponse = {
  ok?: boolean;
  job?: JobDetail;
  error?: string;
} | null;

type MaterialsResponse = {
  ok?: boolean;
  materials?: MaterialListItem[];
  error?: string;
} | null;

type EstimateDraftsResponse = {
  ok?: boolean;
  drafts?: JobEstimateSummary[];
  error?: string;
} | null;

type JobFormState = {
  customerName: string;
  address: string;
  projectType: string;
  notes: string;
  status: (typeof jobStatusOptions)[number];
  estimateDraftId: string;
  attachedEstimateDraft: JobEstimateSummary | null;
  measurements: JobMeasurementRow[];
  materials: JobMaterialRow[];
  labor: JobLaborRow[];
};

const emptyJobForm: JobFormState = {
  customerName: "",
  address: "",
  projectType: "",
  notes: "",
  status: "DRAFT",
  estimateDraftId: "",
  attachedEstimateDraft: null,
  measurements: [],
  materials: [],
  labor: [],
};

function computeMaterialRow(row: JobMaterialRow): JobMaterialRow {
  return {
    ...row,
    total: computeJobLineTotal({
      quantity: row.quantity,
      cost: row.cost,
      markupPercent: row.markupPercent,
    }),
  };
}

function computeLaborRow(row: JobLaborRow): JobLaborRow {
  return {
    ...row,
    total: computeJobLineTotal({
      quantity: row.quantity,
      cost: row.cost,
      markupPercent: row.markupPercent,
    }),
  };
}

function applyJobDetailToForm(job: JobDetail): JobFormState {
  return {
    customerName: job.customerName,
    address: job.address,
    projectType: job.projectType,
    notes: job.notes || "",
    status: job.status,
    estimateDraftId: job.attachedEstimateDraft?.id || "",
    attachedEstimateDraft: job.attachedEstimateDraft,
    measurements: job.measurements,
    materials: job.materials.map(computeMaterialRow),
    labor: job.labor.map(computeLaborRow),
  };
}

export default function JobRecordsManager({
  orgId,
  orgName,
  scopeLinks,
  homebuilder,
  canManage,
}: JobRecordsManagerProps) {
  const router = useRouter();
  const editFormId = useId();
  const editHeading = useRef<HTMLHeadingElement>(null);
  const updating = useRef(false);
  const [jobs, setJobs] = useState<JobListItem[]>([]);
  const [materials, setMaterials] = useState<MaterialListItem[]>([]);
  const [estimateDrafts, setEstimateDrafts] = useState<JobEstimateSummary[]>(
    [],
  );

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [selectedCatalogMaterialId, setSelectedCatalogMaterialId] =
    useState("");
  const [form, setForm] = useState<JobFormState>(emptyJobForm);

  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState("");
  const [requestedPage, setRequestedPage] = useState(1);
  const [pagination, setPagination] = useState<JobsPagination | null>(null);

  const [loadingJobs, setLoadingJobs] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reloadDetail, setReloadDetail] = useState(0);
  const [loadingReferences, setLoadingReferences] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const attachedDraft = form.attachedEstimateDraft;
  const draftChoices = attachedDraft && !estimateDrafts.some((draft) => draft.id === attachedDraft.id)
    ? [attachedDraft, ...estimateDrafts]
    : estimateDrafts;
  const selectedOperationalJobHref = selectedJobId
    ? jobHref(selectedJobId)
    : null;

  function jobHref(id: string) {
    const path = `/app/jobs/records/${encodeURIComponent(id)}`;
    return scopeLinks ? `${path}?orgId=${encodeURIComponent(orgId)}` : path;
  }

  useEffect(() => {
    if (selectedJobId) editHeading.current?.focus();
  }, [selectedJobId]);

  useEffect(() => {
    let cancelled = false;

    async function loadReferences() {
      setLoadingReferences(true);
      try {
        const params = new URLSearchParams({ active: "true", orgId });
        const draftsParams = new URLSearchParams({ orgId });

        const [materialsResponse, draftsResponse] = await Promise.all([
          fetch(`/api/materials?${params.toString()}`, {
            method: "GET",
            cache: "no-store",
          }),
          fetch(`/api/estimates/drafts?${draftsParams.toString()}`, {
            method: "GET",
            cache: "no-store",
          }),
        ]);

        const materialsPayload = (await materialsResponse
          .json()
          .catch(() => null)) as MaterialsResponse;
        const draftsPayload = (await draftsResponse
          .json()
          .catch(() => null)) as EstimateDraftsResponse;

        if (
          !materialsResponse.ok ||
          !materialsPayload?.ok ||
          !Array.isArray(materialsPayload.materials)
        ) {
          throw new Error(
            materialsPayload?.error || "Failed to load materials.",
          );
        }
        if (
          !draftsResponse.ok ||
          !draftsPayload?.ok ||
          !Array.isArray(draftsPayload.drafts)
        ) {
          throw new Error(
            draftsPayload?.error || "Failed to load estimate drafts.",
          );
        }

        if (cancelled) return;
        setMaterials(materialsPayload.materials);
        setEstimateDrafts(draftsPayload.drafts);
      } catch {
        if (cancelled) return;
        setMaterials([]);
        setEstimateDrafts([]);
        setReferenceError("Estimate and material lookups are unavailable right now.");
      } finally {
        if (!cancelled) {
          setLoadingReferences(false);
        }
      }
    }

    void loadReferences();

    return () => {
      cancelled = true;
    };
  }, [orgId]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadJobs() {
      setLoadingJobs(true);
      setListError(null);

      try {
        const params = new URLSearchParams({ page: String(requestedPage), orgId });
        if (deferredSearch.trim()) {
          params.set("q", deferredSearch.trim());
        }
        if (statusFilter) {
          params.set("status", statusFilter);
        }

        const response = await fetch(`/api/jobs?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response
          .json()
          .catch(() => null)) as JobsResponse;
        if (
          !response.ok ||
          !payload?.ok ||
          !payload.pagination ||
          !Array.isArray(payload.jobs)
        ) {
          throw new Error(payload?.error || "Failed to load jobs.");
        }

        if (controller.signal.aborted) return;
        setJobs(payload.jobs);
        setPagination(payload.pagination);
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setJobs([]);
        setPagination(null);
        setListError(
          loadError instanceof Error
            ? loadError.message
            : "Failed to load jobs.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingJobs(false);
        }
      }
    }

    void loadJobs();
    return () => {
      controller.abort();
    };
  }, [
    deferredSearch,
    statusFilter,
    orgId,
    refreshToken,
    requestedPage,
  ]);

  useEffect(() => {
    if (!selectedJobId) return;

    let cancelled = false;
    async function loadJobDetail() {
      setLoadingDetail(true);
      setDetailError(null);
      setError(null);
      setNotice(null);

      try {
        const response = await fetch(`/api/jobs/${selectedJobId}`, {
          method: "GET",
          cache: "no-store",
        });
        const payload = (await response
          .json()
          .catch(() => null)) as JobResponse;
        if (!response.ok || !payload?.ok || !payload.job) {
          throw new Error(payload?.error || "Failed to load job details.");
        }

        if (cancelled) return;
        setForm(applyJobDetailToForm(payload.job));
      } catch {
        if (cancelled) return;
        setDetailError("Couldn't load this job.");
      } finally {
        if (!cancelled) {
          setLoadingDetail(false);
        }
      }
    }

    void loadJobDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedJobId, reloadDetail]);

  function updateForm<K extends keyof JobFormState>(
    field: K,
    value: JobFormState[K],
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function addMeasurement() {
    updateForm("measurements", [
      ...form.measurements,
      createEmptyJobMeasurement(),
    ]);
  }

  function addCustomMaterial() {
    updateForm("materials", [
      ...form.materials,
      computeMaterialRow(createEmptyJobMaterial()),
    ]);
  }

  function addCatalogMaterial() {
    const material = materials.find(
      (entry) => entry.id === selectedCatalogMaterialId,
    );
    if (!material) {
      setError("Select a catalog material first.");
      return;
    }

    updateForm("materials", [
      ...form.materials,
      computeMaterialRow({
        ...createEmptyJobMaterial(),
        materialId: material.id,
        name: material.name,
        quantity: "1",
        unit: material.unit,
        cost: material.baseCost.toFixed(2),
        markupPercent: material.markupPercent.toFixed(2).replace(/\.00$/, ""),
      }),
    ]);
    setSelectedCatalogMaterialId("");
    setError(null);
  }

  function addLabor() {
    updateForm("labor", [
      ...form.labor,
      computeLaborRow(createEmptyJobLabor()),
    ]);
  }

  function updateMeasurement(index: number, patch: Partial<JobMeasurementRow>) {
    updateForm(
      "measurements",
      form.measurements.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  }

  function updateMaterial(index: number, patch: Partial<JobMaterialRow>) {
    updateForm(
      "materials",
      form.materials.map((row, rowIndex) =>
        rowIndex === index
          ? computeMaterialRow({
              ...row,
              ...patch,
            })
          : row,
      ),
    );
  }

  function updateLabor(index: number, patch: Partial<JobLaborRow>) {
    updateForm(
      "labor",
      form.labor.map((row, rowIndex) =>
        rowIndex === index
          ? computeLaborRow({
              ...row,
              ...patch,
            })
          : row,
      ),
    );
  }

  function removeMeasurement(index: number) {
    updateForm(
      "measurements",
      form.measurements.filter((_, rowIndex) => rowIndex !== index),
    );
  }

  function removeMaterial(index: number) {
    updateForm(
      "materials",
      form.materials.filter((_, rowIndex) => rowIndex !== index),
    );
  }

  function removeLabor(index: number) {
    updateForm(
      "labor",
      form.labor.filter((_, rowIndex) => rowIndex !== index),
    );
  }

  async function saveJob() {
    if (!canManage || !selectedJobId || updating.current) return;

    updating.current = true;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const body = {
        customerName: form.customerName,
        address: form.address,
        projectType: form.projectType,
        notes: form.notes,
        status: form.status,
        estimateDraftId: form.estimateDraftId || null,
        measurements: form.measurements.map((row) => ({
          label: row.label,
          value: row.value,
          unit: row.unit,
          notes: row.notes,
        })),
        materials: form.materials.map((row) => ({
          id: row.id,
          materialId: row.materialId,
          name: row.name,
          quantity: row.quantity,
          unit: row.unit,
          cost: row.cost,
          markupPercent: row.markupPercent,
          notes: row.notes,
        })),
        labor: form.labor.map((row) => ({
          id: row.id,
          description: row.description,
          quantity: row.quantity,
          unit: row.unit,
          cost: row.cost,
          markupPercent: row.markupPercent,
          notes: row.notes,
        })),
      };

      const response = await fetch(
        `/api/jobs/${encodeURIComponent(selectedJobId)}`,
        {
          method: "PUT",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );

      const payload = (await response.json().catch(() => null)) as JobResponse;
      if (!response.ok || !payload?.ok || !payload.job) {
        throw new Error(payload?.error || "Failed to save job.");
      }

      setForm(applyJobDetailToForm(payload.job));
      setNotice("Job updated.");
      setRefreshToken((current) => current + 1);
      router.refresh();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Failed to save job.",
      );
    } finally {
      updating.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="job-records-shell">
      <section className="card">
        <div className="invoice-header-row">
          <div className="stack-cell">
            <h1>Job records &amp; costs</h1>
            <p className="muted">
              Measurements, materials, labor, and estimates for {orgName}.
            </p>
            <p className="muted">
              Open a job to manage its schedule, crew, and progress.
            </p>
          </div>
          <div className="portal-empty-actions">
            {canManage ? (
              <NewJobDialog
                orgId={orgId}
                homebuilder={homebuilder}
                disabled={saving}
                onCreated={(job) => router.push(jobHref(job.id))}
              />
            ) : null}
            {selectedOperationalJobHref ? (
              <button
                className="btn secondary"
                type="button"
                onClick={() => router.push(selectedOperationalJobHref)}
              >
                Open job
              </button>
            ) : null}
            <button
              className="btn secondary"
              type="button"
              onClick={() =>
                router.push(
                  scopeLinks
                    ? `/app/jobs/records/costing?orgId=${orgId}`
                    : "/app/jobs/records/costing",
                )
              }
            >
              Costing Workspace
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={() =>
                router.push(
                  scopeLinks
                    ? `/app/purchase-orders?orgId=${orgId}${selectedJobId ? `&jobId=${selectedJobId}` : ""}`
                    : `/app/purchase-orders${selectedJobId ? `?jobId=${selectedJobId}` : ""}`,
                )
              }
            >
              Purchase Orders
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={() =>
                router.push(
                  scopeLinks
                    ? `/app/expenses?orgId=${orgId}${selectedJobId ? `&jobId=${selectedJobId}` : ""}`
                    : `/app/expenses${selectedJobId ? `?jobId=${selectedJobId}` : ""}`,
                )
              }
            >
              Expenses
            </button>
          </div>
        </div>

      </section>

      <div className={selectedJobId ? "job-records-grid" : "job-records-grid job-records-grid--list-only"}>
        <section className="card">
          <div className="invoice-header-row">
            <div className="stack-cell">
              <h2>Find a job</h2>
              <p className="muted">Search by customer, address, or project.</p>
            </div>
          </div>

          <form
            className="filters"
            style={{ marginTop: 12 }}
            onSubmit={(event) => event.preventDefault()}
          >
            <label>
              Search
              <input
                type="search"
                value={search}
                maxLength={JOB_RECORDS_SEARCH_LIMIT}
                onChange={(event) => {
                  setSearch(event.currentTarget.value);
                  setRequestedPage(1);
                }}
                placeholder="Customer, address, project type"
              />
            </label>
            <label>
              Status
              <select
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.currentTarget.value);
                  setRequestedPage(1);
                }}
              >
                <option value="">All</option>
                {jobStatusOptions.map((status) => (
                  <option key={status} value={status}>
                    {status.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
          </form>

          {loadingJobs ? (
            <div className="portal-empty-state job-records-empty">
              <strong>Loading jobs...</strong>
            </div>
          ) : listError ? (
            <div className="portal-empty-state job-records-empty">
              <p role="alert">{listError}</p>
              <button className="btn secondary" type="button" onClick={() => setRefreshToken((current) => current + 1)}>
                Try again
              </button>
            </div>
          ) : jobs.length === 0 ? (
            <div className="portal-empty-state job-records-empty">
              <strong>
                {deferredSearch.trim() || statusFilter
                  ? "No matching job records."
                  : "No operational records yet."}
              </strong>
              <p className="muted">
                {deferredSearch.trim() || statusFilter
                  ? "Try a different customer, address, or status."
                  : "Create your first operational job record to track measurements, materials, labor, and estimate links."}
              </p>
              {deferredSearch.trim() || statusFilter ? (
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                    setRequestedPage(1);
                  }}
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <div className="job-records-list">
              {jobs.map((job) => (
                <button
                  key={job.id}
                  className={`job-records-list-item ${selectedJobId === job.id ? "active" : ""}`}
                  type="button"
                  aria-pressed={selectedJobId === job.id}
                  disabled={saving}
                  onClick={() => {
                    if (selectedJobId === job.id) {
                      if (detailError) setReloadDetail((current) => current + 1);
                      editHeading.current?.focus();
                      return;
                    }
                    setSelectedCatalogMaterialId("");
                    setLoadingDetail(true);
                    setSelectedJobId(job.id);
                    setError(null);
                    setNotice(null);
                  }}
                >
                  <div className="stack-cell">
                    <strong>{job.customerName}</strong>
                    <span className="muted">{job.projectType}</span>
                    <span className="muted">{job.address}</span>
                  </div>
                  <div className="quick-meta">
                    <span className="badge">
                      {job.status.replace(/_/g, " ")}
                    </span>
                    {job.estimateDraft ? (
                      <span className="badge status-success">
                        Estimate linked
                      </span>
                    ) : null}
                  </div>
                  <span className="muted">
                    {job.counts.measurements} measurements •{" "}
                    {job.counts.materials} materials • {job.counts.labor} labor
                  </span>
                </button>
              ))}
            </div>
          )}
          {!loadingJobs && pagination && pagination.total > 0 ? (
            <div className="filters">
              <p className="muted" role="status">
                Showing{" "}
                {(
                  (pagination.page - 1) * JOB_RECORDS_PAGE_SIZE +
                  1
                ).toLocaleString()}
                –
                {Math.min(
                  pagination.page * JOB_RECORDS_PAGE_SIZE,
                  pagination.total,
                ).toLocaleString()}{" "}
                of {pagination.total.toLocaleString()} jobs
              </p>
              {pagination.pageCount > 1 ? (
                <nav
                  className="portal-empty-actions"
                  aria-label="Job record pages"
                >
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={pagination.page === 1}
                    onClick={() => setRequestedPage(pagination.page - 1)}
                  >
                    Previous
                  </button>
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={pagination.page === pagination.pageCount}
                    onClick={() => setRequestedPage(pagination.page + 1)}
                  >
                    Next
                  </button>
                </nav>
              ) : null}
            </div>
          ) : null}
        </section>

        {selectedJobId && <section className="card">
          <div className="invoice-header-row">
            <div className="stack-cell">
              <h2 tabIndex={-1} ref={editHeading}>Edit job record</h2>
              <p className="muted">
                Edit job info, attach an estimate, and maintain structured
                production data when you need it.
              </p>
            </div>
          </div>

          {loadingDetail ? (
            <div className="portal-empty-state job-records-empty">
              <strong>Loading job details...</strong>
            </div>
          ) : detailError ? (
            <div className="portal-empty-state job-records-empty">
              <p role="alert">{detailError}</p>
              <button className="btn secondary" type="button" onClick={() => setReloadDetail((current) => current + 1)}>
                Try again
              </button>
            </div>
          ) : (
            <>
              {referenceError ? <p className="muted">{referenceError}</p> : null}
              <form
                id={editFormId}
                className="auth-form"
                style={{ marginTop: 14 }}
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveJob();
                }}
              >
                <div className="grid two-col">
                  <label>
                    Customer name
                    <input
                      value={form.customerName}
                      onChange={(event) =>
                        updateForm("customerName", event.currentTarget.value)
                      }
                      placeholder="Maria Ramirez"
                    />
                  </label>

                  <label>
                    Status
                    <select
                      value={form.status}
                      onChange={(event) =>
                        updateForm(
                          "status",
                          event.currentTarget.value as JobFormState["status"],
                        )
                      }
                    >
                      {jobStatusOptions.map((status) => (
                        <option key={status} value={status}>
                          {status.replace(/_/g, " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid two-col">
                  <label>
                    Address
                    <input
                      value={form.address}
                      onChange={(event) =>
                        updateForm("address", event.currentTarget.value)
                      }
                      placeholder="123 Cedar Ave, Tacoma, WA"
                    />
                  </label>

                  <label>
                    Project type
                    <input
                      value={form.projectType}
                      onChange={(event) =>
                        updateForm("projectType", event.currentTarget.value)
                      }
                      placeholder="Landscape install"
                    />
                  </label>
                </div>

                <label>
                  Attach estimate draft
                  <select
                    value={form.estimateDraftId}
                    onChange={(event) =>
                      updateForm("estimateDraftId", event.currentTarget.value)
                    }
                    disabled={loadingReferences}
                  >
                    <option value="">No draft attached</option>
                    {draftChoices.map((draft) => (
                      <option key={draft.id} value={draft.id}>
                        {draft.projectName} ·{" "}
                        {draft.customerName || "No customer"} ·{" "}
                        {formatEstimateCurrency(draft.finalTotal)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Notes
                  <textarea
                    value={form.notes}
                    onChange={(event) =>
                      updateForm("notes", event.currentTarget.value)
                    }
                    rows={4}
                    placeholder="Crew access notes, scope reminders, punch items, or customer requests."
                  />
                </label>
              </form>

              <section className="job-records-section">
                <div className="invoice-header-row">
                  <div className="stack-cell">
                    <h4>Measurements</h4>
                  </div>
                  <button
                    className="btn secondary"
                    type="button"
                    onClick={addMeasurement}
                  >
                    Add Measurement
                  </button>
                </div>

                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Label</th>
                        <th>Value</th>
                        <th>Unit</th>
                        <th>Notes</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {form.measurements.length === 0 ? (
                        <tr>
                          <td className="muted" colSpan={5}>
                            No measurements attached yet.
                          </td>
                        </tr>
                      ) : (
                        form.measurements.map((row, index) => (
                          <tr key={row.id}>
                            <td>
                              <input
                                value={row.label}
                                onChange={(event) =>
                                  updateMeasurement(index, {
                                    label: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.value}
                                onChange={(event) =>
                                  updateMeasurement(index, {
                                    value: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.unit}
                                onChange={(event) =>
                                  updateMeasurement(index, {
                                    unit: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.notes}
                                onChange={(event) =>
                                  updateMeasurement(index, {
                                    notes: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <button
                                className="btn secondary"
                                type="button"
                                onClick={() => removeMeasurement(index)}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="job-records-section">
                <div className="invoice-header-row">
                  <div className="stack-cell">
                    <h4>Job Materials</h4>
                  </div>
                  <div className="portal-empty-actions">
                    <select
                      value={selectedCatalogMaterialId}
                      onChange={(event) =>
                        setSelectedCatalogMaterialId(event.currentTarget.value)
                      }
                      disabled={loadingReferences}
                    >
                      <option value="">Select catalog material</option>
                      {materials.map((material) => (
                        <option key={material.id} value={material.id}>
                          {material.category} · {material.name}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn primary"
                      type="button"
                      onClick={addCatalogMaterial}
                      disabled={!selectedCatalogMaterialId}
                    >
                      Add Catalog
                    </button>
                    <button
                      className="btn secondary"
                      type="button"
                      onClick={addCustomMaterial}
                    >
                      Add Custom
                    </button>
                  </div>
                </div>

                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Material</th>
                        <th>Qty</th>
                        <th>Unit</th>
                        <th>Cost</th>
                        <th>Markup</th>
                        <th>Total</th>
                        <th>Notes</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {form.materials.length === 0 ? (
                        <tr>
                          <td className="muted" colSpan={8}>
                            No materials attached yet.
                          </td>
                        </tr>
                      ) : (
                        form.materials.map((row, index) => (
                          <tr key={row.id}>
                            <td>
                              <input
                                value={row.name}
                                onChange={(event) =>
                                  updateMaterial(index, {
                                    name: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.quantity}
                                onChange={(event) =>
                                  updateMaterial(index, {
                                    quantity: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.unit}
                                onChange={(event) =>
                                  updateMaterial(index, {
                                    unit: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.cost}
                                onChange={(event) =>
                                  updateMaterial(index, {
                                    cost: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.markupPercent}
                                onChange={(event) =>
                                  updateMaterial(index, {
                                    markupPercent: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <strong>
                                {formatEstimateCurrency(row.total)}
                              </strong>
                            </td>
                            <td>
                              <input
                                value={row.notes}
                                onChange={(event) =>
                                  updateMaterial(index, {
                                    notes: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <button
                                className="btn secondary"
                                type="button"
                                onClick={() => removeMaterial(index)}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="job-records-section">
                <div className="invoice-header-row">
                  <div className="stack-cell">
                    <h4>Job Labor</h4>
                  </div>
                  <button
                    className="btn secondary"
                    type="button"
                    onClick={addLabor}
                  >
                    Add Labor
                  </button>
                </div>

                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Description</th>
                        <th>Qty</th>
                        <th>Unit</th>
                        <th>Cost</th>
                        <th>Markup</th>
                        <th>Total</th>
                        <th>Notes</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {form.labor.length === 0 ? (
                        <tr>
                          <td className="muted" colSpan={8}>
                            No labor attached yet.
                          </td>
                        </tr>
                      ) : (
                        form.labor.map((row, index) => (
                          <tr key={row.id}>
                            <td>
                              <input
                                value={row.description}
                                onChange={(event) =>
                                  updateLabor(index, {
                                    description: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.quantity}
                                onChange={(event) =>
                                  updateLabor(index, {
                                    quantity: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.unit}
                                onChange={(event) =>
                                  updateLabor(index, {
                                    unit: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.cost}
                                onChange={(event) =>
                                  updateLabor(index, {
                                    cost: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                value={row.markupPercent}
                                onChange={(event) =>
                                  updateLabor(index, {
                                    markupPercent: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <strong>
                                {formatEstimateCurrency(row.total)}
                              </strong>
                            </td>
                            <td>
                              <input
                                value={row.notes}
                                onChange={(event) =>
                                  updateLabor(index, {
                                    notes: event.currentTarget.value,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <button
                                className="btn secondary"
                                type="button"
                                onClick={() => removeLabor(index)}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="portal-empty-actions" style={{ marginTop: 18 }}>
                <button className="btn primary" type="submit" form={editFormId} disabled={saving || !canManage}>
                  {saving ? "Saving…" : "Save job"}
                </button>
              </div>
              {error ? <p className="form-status" role="alert">{error}</p> : null}
              {notice ? <p className="form-status" role="status">{notice}</p> : null}
            </>
          )}
        </section>}
      </div>
    </div>
  );
}
