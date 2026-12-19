"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { formatJobReferenceLabel, type JobListItem } from "@/lib/job-records";
import {
  businessExpenseCategorySuggestions,
  formatExpenseAmountInput,
  type BusinessExpenseListItem,
} from "@/lib/business-expenses";
import type { PurchaseOrderListItem } from "@/lib/purchase-orders";

import {
  FINANCE_REGISTER_SEARCH_LIMIT,
  type FinanceRegisterPage,
} from "@/lib/finance-register-page";
import FinanceRegisterControls from "../_lib/finance-register-controls";

import {
  retainSelectedReferenceOptions,
  SCOPED_REFERENCE_QUERY_LIMIT,
} from "@/lib/scoped-reference-picker";
import { useScopedReferenceSearch } from "../_lib/use-scoped-reference-search";

type JobReference = Pick<
  JobListItem,
  "id" | "customerName" | "projectType" | "address"
>;
type OrderReference = Pick<
  PurchaseOrderListItem,
  "id" | "poNumber" | "title"
> & { status: string };

type ExpenseSummary = {
  totalCount: number;
  total: number;
  withReceipts: number;
};
const emptyExpenseSummary: ExpenseSummary = {
  totalCount: 0,
  total: 0,
  withReceipts: 0,
};

type BusinessExpensesManagerProps = {
  orgId: string;
  orgName: string;
  mobile: boolean;
  canManage: boolean;
  initialJobId: string | null;
};

type ExpensesResponse = {
  ok?: boolean;
  expenses?: BusinessExpenseListItem[];
  pagination?: FinanceRegisterPage;
  summary?: ExpenseSummary;
  categories?: string[];
  error?: string;
} | null;

type ExpenseResponse = {
  ok?: boolean;
  expense?: BusinessExpenseListItem;
  error?: string;
} | null;

type JobsResponse = {
  ok?: boolean;
  jobs?: JobListItem[];
  error?: string;
} | null;

type PurchaseOrdersResponse = {
  ok?: boolean;
  purchaseOrders?: PurchaseOrderListItem[];
  error?: string;
} | null;

type SignedUrlResponse = {
  ok?: boolean;
  url?: string | null;
  error?: string;
} | null;

type ExpenseFormState = {
  jobId: string;
  purchaseOrderId: string;
  expenseDate: string;
  vendorName: string;
  category: string;
  description: string;
  amount: string;
  notes: string;
};

const defaultFormState: ExpenseFormState = {
  jobId: "",
  purchaseOrderId: "",
  expenseDate: new Date().toISOString().slice(0, 10),
  vendorName: "",
  category: "Materials",
  description: "",
  amount: "0.00",
  notes: "",
};

function formatMoney(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function applyExpenseToForm(
  expense: BusinessExpenseListItem,
): ExpenseFormState {
  return {
    jobId: expense.job?.id || "",
    purchaseOrderId: expense.purchaseOrder?.id || "",
    expenseDate: expense.expenseDate.slice(0, 10),
    vendorName: expense.vendorName || "",
    category: expense.category,
    description: expense.description,
    amount: formatExpenseAmountInput(expense.amount),
    notes: expense.notes || "",
  };
}

function buildScopedQuery(input: {
  orgId: string;
  search: string;
  category: string;
  jobId: string;
  page: number;
}): string {
  const params = new URLSearchParams({ orgId: input.orgId, page: String(input.page) });
  if (input.search.trim()) {
    params.set("q", input.search.trim());
  }
  if (input.category) {
    params.set("category", input.category);
  }
  if (input.jobId) {
    params.set("jobId", input.jobId);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function getBusinessExpensesCopy(locale: string) {
  const isSpanish = locale.startsWith("es");
  if (isSpanish) {
    return {
      errors: {
        loadJobs: "No se pudieron cargar los trabajos.",
        loadPurchaseOrders: "No se pudieron cargar las órdenes de compra.",
        loadReferences: "No se pudieron cargar las referencias de gastos.",
        loadExpenses: "No se pudieron cargar los gastos.",
        readOnlySave: "Los usuarios en solo lectura no pueden guardar gastos.",
        save: "No se pudo guardar el gasto.",
        delete: "No se pudo eliminar el gasto.",
        saveBeforeReceipt: "Guarda el gasto antes de adjuntar un recibo.",
        chooseReceipt: "Elige primero una imagen del recibo.",
        uploadReceipt: "No se pudo subir el recibo.",
        removeReceipt: "No se pudo quitar el recibo.",
        noReceipt: "Todavía no hay un recibo adjunto.",
        openReceipt: "No se pudo abrir el recibo.",
      },
      notices: {
        updated: "Gasto actualizado.",
        created: "Gasto creado.",
        deleted: "Gasto eliminado.",
        receiptAttached: "Recibo adjuntado.",
        receiptRemoved: "Recibo eliminado.",
      },
      title: "Libro de gastos",
      subtitle: (orgName: string) =>
        `Registra recibos, proveedores, órdenes de compra y gastos por trabajo para ${orgName}.`,
      operationalJobHint:
        "Usa la página de trabajo operativo para despacho, agenda, seguimiento y comunicación con el cliente.",
      openOperationalJob: "Abrir trabajo operativo",
      newExpense: "Registrar gasto",
      summary: {
        expenseCount: "Gastos",
        receiptsAttached: "Recibos adjuntos",
        trackedSpend: "Gasto registrado",
      },
      lookup: {
        title: "Buscar gastos",
        subtitle:
          "Encuentra costos ligados al trabajo cuando necesites recibos, OC o detalle de costos.",
        search: "Buscar",
        searchPlaceholder: "Proveedor, categoría, descripción",
        category: "Categoría",
        allCategories: "Todas las categorías",
        job: "Trabajo",
        allJobs: "Todos los trabajos",
        table: {
          date: "Fecha",
          description: "Descripción",
          category: "Categoría",
          jobPo: "Trabajo / OC",
          amount: "Monto",
          loading: "Cargando gastos...",
          empty: "Aún no hay gastos.",
          noVendor: "Sin proveedor",
          noJob: "-",
        },
      },
      editor: {
        editTitle: "Editar gasto",
        addTitle: "Registrar gasto",
        subtitle:
          "Adjunta el recibo después de guardar. Actualmente las subidas soportan archivos de imagen.",
        loading: "Cargando...",
        expenseDate: "Fecha del gasto",
        category: "Categoría",
        job: "Trabajo",
        noLinkedJob: "Sin trabajo vinculado",
        purchaseOrder: "Orden de compra",
        noLinkedPo: "Sin OC vinculada",
        vendor: "Proveedor",
        amount: "Monto",
        description: "Descripción",
        notes: "Notas",
        saving: "Guardando...",
        save: "Guardar gasto",
        create: "Crear gasto",
        delete: "Eliminar gasto",
      },
      receipt: {
        title: "Recibo",
        subtitle: "Sube una imagen del recibo después de guardar el gasto.",
        image: "Imagen del recibo",
        uploading: "Subiendo...",
        upload: "Subir recibo",
        open: "Abrir recibo",
        remove: "Quitar recibo",
        attached: "Recibo adjuntado.",
        empty: "Todavía no hay un recibo adjunto.",
      },
    };
  }

  return {
    errors: {
      loadJobs: "Failed to load jobs.",
      loadPurchaseOrders: "Failed to load purchase orders.",
      loadReferences: "Failed to load expense references.",
      loadExpenses: "Failed to load expenses.",
      readOnlySave: "Read-only users cannot save expenses.",
      save: "Failed to save expense.",
      delete: "Failed to delete expense.",
      saveBeforeReceipt: "Save the expense first before attaching a receipt.",
      chooseReceipt: "Choose a receipt image first.",
      uploadReceipt: "Failed to upload receipt.",
      removeReceipt: "Failed to remove receipt.",
      noReceipt: "No receipt attached yet.",
      openReceipt: "Failed to open receipt.",
    },
    notices: {
      updated: "Expense updated.",
      created: "Expense created.",
      deleted: "Expense deleted.",
      receiptAttached: "Receipt attached.",
      receiptRemoved: "Receipt removed.",
    },
    title: "Expense Ledger",
    subtitle: (orgName: string) =>
      `Track receipts, vendors, purchase orders, and job-level expenses for ${orgName}.`,
    operationalJobHint:
      "Use the Operational Job page for dispatch, schedule, tracking, and customer communication.",
    openOperationalJob: "Open Operational Job",
    newExpense: "Log Expense",
    summary: {
      expenseCount: "Expenses",
      receiptsAttached: "Receipts Attached",
      trackedSpend: "Tracked Spend",
    },
    lookup: {
      title: "Find Expenses",
      subtitle:
        "Find job-linked spend when you need receipts, PO linkage, or cost detail.",
      search: "Search",
      searchPlaceholder: "Vendor, category, description",
      category: "Category",
      allCategories: "All categories",
      job: "Job",
      allJobs: "All jobs",
      table: {
        date: "Date",
        description: "Description",
        category: "Category",
        jobPo: "Job / PO",
        amount: "Amount",
        loading: "Loading expenses...",
        empty: "No expenses yet.",
        noVendor: "No vendor listed",
        noJob: "-",
      },
    },
    editor: {
      editTitle: "Edit Expense",
      addTitle: "Log Expense",
      subtitle:
        "Attach the receipt after saving. Receipt uploads currently support image files.",
      loading: "Loading...",
      expenseDate: "Expense date",
      category: "Category",
      job: "Job",
      noLinkedJob: "No linked job",
      purchaseOrder: "Purchase order",
      noLinkedPo: "No linked PO",
      vendor: "Vendor / supplier",
      amount: "Amount",
      description: "Description",
      notes: "Notes",
      saving: "Saving...",
      save: "Save Expense",
      create: "Create Expense",
      delete: "Delete Expense",
    },
    receipt: {
      title: "Receipt",
      subtitle: "Upload a receipt image after the expense is saved.",
      image: "Receipt image",
      uploading: "Uploading...",
      upload: "Upload Receipt",
      open: "Open Receipt",
      remove: "Remove Receipt",
      attached: "Receipt attached.",
      empty: "No receipt attached yet.",
    },
  };
}

export default function BusinessExpensesManager({
  orgId,
  orgName,
  mobile,
  canManage,
  initialJobId,
}: BusinessExpensesManagerProps) {
  const locale = useLocale();
  const displayLocale = locale.startsWith("es") ? "es-US" : "en-US";
  const copy = useMemo(() => getBusinessExpensesCopy(locale), [locale]);
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const [expenses, setExpenses] = useState<BusinessExpenseListItem[]>([]);
  const [jobs, setJobs] = useState<JobListItem[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderListItem[]>(
    [],
  );
  const [selectedExpenseId, setSelectedExpenseId] = useState<string | null>(
    null,
  );
  const [selectedExpense, setSelectedExpense] =
    useState<BusinessExpenseListItem | null>(null);
  const [form, setForm] = useState<ExpenseFormState>({
    ...defaultFormState,
    jobId: initialJobId || "",
  });

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<FinanceRegisterPage | null>(
    null,
  );
  const [summary, setSummary] = useState<ExpenseSummary>(emptyExpenseSummary);
  const [workspaceCategories, setWorkspaceCategories] = useState<string[]>([]);
  const deferredSearch = useDeferredValue(search);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [jobFilter, setJobFilter] = useState(initialJobId || "");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingReferences, setLoadingReferences] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const currentOperationalJobId = selectedExpenseId
    ? form.jobId || ""
    : jobFilter || form.jobId || "";
  const selectedOperationalJobHref = currentOperationalJobId
    ? buildWorkspaceHref(`/app/jobs/records/${encodeURIComponent(currentOperationalJobId)}`, { orgId, mobile })
    : null;

  useEffect(() => {
    let cancelled = false;

    async function loadReferences() {
      setLoadingReferences(true);
      try {
        const params = new URLSearchParams({ orgId });

        const [jobsResponse, purchaseOrdersResponse] = await Promise.all([
          fetch(`/api/jobs?${params.toString()}`, {
            method: "GET",
            cache: "no-store",
          }),
          fetch(`/api/purchase-orders?${params.toString()}`, {
            method: "GET",
            cache: "no-store",
          }),
        ]);

        const jobsPayload = (await jobsResponse
          .json()
          .catch(() => null)) as JobsResponse;
        const purchaseOrdersPayload = (await purchaseOrdersResponse
          .json()
          .catch(() => null)) as PurchaseOrdersResponse;

        if (
          !jobsResponse.ok ||
          !jobsPayload?.ok ||
          !Array.isArray(jobsPayload.jobs)
        ) {
          throw new Error(jobsPayload?.error || copy.errors.loadJobs);
        }
        if (
          !purchaseOrdersResponse.ok ||
          !purchaseOrdersPayload?.ok ||
          !Array.isArray(purchaseOrdersPayload.purchaseOrders)
        ) {
          throw new Error(
            purchaseOrdersPayload?.error || copy.errors.loadPurchaseOrders,
          );
        }

        if (cancelled) return;
        setJobs(jobsPayload.jobs);
        setPurchaseOrders(
          purchaseOrdersPayload.purchaseOrders.filter(
            (purchaseOrder) => purchaseOrder.status !== "CANCELLED",
          ),
        );
      } catch (loadError) {
        if (cancelled) return;
        setJobs([]);
        setPurchaseOrders([]);
        setError(
          loadError instanceof Error
            ? loadError.message
            : copy.errors.loadReferences,
        );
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
  }, [
    copy.errors.loadJobs,
    copy.errors.loadPurchaseOrders,
    copy.errors.loadReferences,
    orgId,
    refreshToken,
  ]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadExpenses() {
      setLoadingList(true);

      try {
        const response = await fetch(
          `/api/business-expenses${buildScopedQuery({
            orgId,
            search: deferredSearch,
            category: categoryFilter,
            jobId: jobFilter,
            page,
          })}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const payload = (await response
          .json()
          .catch(() => null)) as ExpensesResponse;
        if (
          !response.ok ||
          !payload?.ok ||
          !payload.pagination ||
          !payload.summary ||
          !payload.categories ||
          !Array.isArray(payload.expenses)
        ) {
          throw new Error(payload?.error || copy.errors.loadExpenses);
        }

        if (controller.signal.aborted) return;
        setExpenses(payload.expenses);
        setPagination(payload.pagination);
        setSummary(payload.summary);
        setWorkspaceCategories(payload.categories);
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setExpenses([]);
        setPagination(null);
        setSummary(emptyExpenseSummary);
        setError(
          loadError instanceof Error
            ? loadError.message
            : copy.errors.loadExpenses,
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingList(false);
        }
      }
    }

    void loadExpenses();
    return () => {
      controller.abort();
    };
  }, [
    categoryFilter,
    copy.errors.loadExpenses,
    deferredSearch,
    jobFilter,
    orgId,
    refreshToken,
    page,
  ]);

  const categories = useMemo(
    () =>
      Array.from(
        new Set([
          ...businessExpenseCategorySuggestions,
          ...workspaceCategories,
        ]),
      ),
    [workspaceCategories],
  );
  const [jobReferenceQuery, setJobReferenceQuery] = useState("");
  const [orderReferenceQuery, setOrderReferenceQuery] = useState("");
  const [pickedFilterJob, setPickedFilterJob] = useState<JobReference | null>(
    null,
  );
  const [pickedEditorJob, setPickedEditorJob] = useState<JobReference | null>(
    null,
  );
  const [pickedEditorOrder, setPickedEditorOrder] =
    useState<OrderReference | null>(null);
  const jobReference = useScopedReferenceSearch<JobReference>({
    orgId,
    path: "/api/jobs",
    responseKey: "jobs",
    query: jobReferenceQuery,
  });
  const orderReference = useScopedReferenceSearch<OrderReference>({
    orgId,
    path: "/api/purchase-orders",
    responseKey: "purchaseOrders",
    query: orderReferenceQuery,
  });
  const liveJobs = jobReference.active ? (jobReference.rows ?? []) : jobs;
  const filterJobOptions = retainSelectedReferenceOptions<JobReference>(
    liveJobs,
    [jobFilter],
    [pickedFilterJob, selectedExpense?.job, ...jobs],
  );
  const editorJobOptions = retainSelectedReferenceOptions<JobReference>(
    liveJobs,
    [form.jobId],
    [pickedEditorJob, pickedFilterJob, selectedExpense?.job, ...jobs],
  );
  const currentOrders = (
    orderReference.active ? (orderReference.rows ?? []) : purchaseOrders
  ).filter(
    (order) =>
      order.status !== "CANCELLED" || order.id === form.purchaseOrderId,
  );
  const purchaseOrderOptions = retainSelectedReferenceOptions<OrderReference>(
    currentOrders,
    [form.purchaseOrderId],
    [pickedEditorOrder, selectedExpense?.purchaseOrder, ...purchaseOrders],
  );
  const referenceCopy = locale.startsWith("es")
    ? {
        job: "Buscar trabajos anteriores",
        editorJob: "Buscar trabajos para vincular",
        order: "Buscar órdenes de compra anteriores",
        pending: "Buscando…",
        empty: "No se encontraron resultados.",
        failed: "No se pudo buscar.",
        selectedJob: "Trabajo seleccionado",
        selectedOrder: "Orden de compra seleccionada",
      }
    : {
        job: "Search older jobs",
        editorJob: "Search jobs to link",
        order: "Search older purchase orders",
        pending: "Searching…",
        empty: "No matches.",
        failed: "Lookup failed.",
        selectedJob: "Selected job",
        selectedOrder: "Selected purchase order",
      };
  const referenceStatus = (lookup: {
    active: boolean;
    loading: boolean;
    failed: boolean;
    rows?: unknown[];
  }) =>
    lookup.active ? (
      <small className="muted" role="status">
        {lookup.loading
          ? referenceCopy.pending
          : lookup.failed
            ? referenceCopy.failed
            : lookup.rows?.length === 0
              ? referenceCopy.empty
              : ""}
      </small>
    ) : null;

  function resetEditor(nextJobId = jobFilter || initialJobId || "") {
    setSelectedExpenseId(null);
    setSelectedExpense(null);
    setForm({
      ...defaultFormState,
      jobId: nextJobId,
    });
    if (fileRef.current) {
      fileRef.current.value = "";
    }
  }

  function beginCreate() {
    resetEditor();
    setNotice(null);
    setError(null);
    editorHeading.current?.focus();
  }

  function updateForm<K extends keyof ExpenseFormState>(
    field: K,
    value: ExpenseFormState[K],
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function saveExpense() {
    if (!canManage) {
      setError(copy.errors.readOnlySave);
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const body = {
        ...(!selectedExpenseId ? { orgId } : {}),
        jobId: form.jobId || null,
        purchaseOrderId: form.purchaseOrderId || null,
        expenseDate: form.expenseDate,
        vendorName: form.vendorName,
        category: form.category,
        description: form.description,
        amount: form.amount,
        notes: form.notes,
      };

      const response = await fetch(
        selectedExpenseId
          ? `/api/business-expenses/${selectedExpenseId}`
          : "/api/business-expenses",
        {
          method: selectedExpenseId ? "PATCH" : "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        },
      );

      const payload = (await response
        .json()
        .catch(() => null)) as ExpenseResponse;
      if (!response.ok || !payload?.ok || !payload.expense) {
        throw new Error(payload?.error || copy.errors.save);
      }

      setSelectedExpenseId(payload.expense.id);
      setSelectedExpense(payload.expense);
      setForm(applyExpenseToForm(payload.expense));
      setNotice(
        selectedExpenseId ? copy.notices.updated : copy.notices.created,
      );
      setRefreshToken((current) => current + 1);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : copy.errors.save,
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteSelectedExpense() {
    if (!selectedExpenseId || !canManage) return;

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(
        `/api/business-expenses/${selectedExpenseId}`,
        {
          method: "DELETE",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || copy.errors.delete);
      }

      setNotice(copy.notices.deleted);
      resetEditor();
      setRefreshToken((current) => current + 1);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : copy.errors.delete,
      );
    } finally {
      setSaving(false);
    }
  }

  async function uploadReceipt() {
    if (!selectedExpenseId) {
      setError(copy.errors.saveBeforeReceipt);
      return;
    }

    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError(copy.errors.chooseReceipt);
      return;
    }

    setUploadingReceipt(true);
    setError(null);
    setNotice(null);

    try {
      const formData = new FormData();
      formData.set("receipt", file);

      const response = await fetch(
        `/api/business-expenses/${selectedExpenseId}/receipt`,
        {
          method: "POST",
          body: formData,
        },
      );

      const payload = (await response
        .json()
        .catch(() => null)) as ExpenseResponse;
      if (!response.ok || !payload?.ok || !payload.expense) {
        throw new Error(payload?.error || copy.errors.uploadReceipt);
      }

      setSelectedExpense(payload.expense);
      setNotice(copy.notices.receiptAttached);
      setRefreshToken((current) => current + 1);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : copy.errors.uploadReceipt,
      );
    } finally {
      setUploadingReceipt(false);
    }
  }

  async function removeReceipt() {
    if (!selectedExpenseId) return;

    setUploadingReceipt(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(
        `/api/business-expenses/${selectedExpenseId}/receipt`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({ clear: true }),
        },
      );

      const payload = (await response
        .json()
        .catch(() => null)) as ExpenseResponse;
      if (!response.ok || !payload?.ok || !payload.expense) {
        throw new Error(payload?.error || copy.errors.removeReceipt);
      }

      setSelectedExpense(payload.expense);
      setNotice(copy.notices.receiptRemoved);
      setRefreshToken((current) => current + 1);
    } catch (removeError) {
      setError(
        removeError instanceof Error
          ? removeError.message
          : copy.errors.removeReceipt,
      );
    } finally {
      setUploadingReceipt(false);
    }
  }

  async function openReceipt() {
    if (!selectedExpense?.receiptPhotoId) {
      setError(copy.errors.noReceipt);
      return;
    }

    try {
      const response = await fetch(
        `/api/photos/${selectedExpense.receiptPhotoId}/signed-url`,
        {
          method: "GET",
          cache: "no-store",
        },
      );
      const payload = (await response
        .json()
        .catch(() => null)) as SignedUrlResponse;
      if (!response.ok || !payload?.ok || !payload.url) {
        throw new Error(payload?.error || copy.errors.openReceipt);
      }

      window.open(payload.url, "_blank", "noopener,noreferrer");
    } catch (receiptError) {
      setError(
        receiptError instanceof Error
          ? receiptError.message
          : copy.errors.openReceipt,
      );
    }
  }

  return (
    <div className="job-records-shell workspace-ledger expense-register">
      <section className="card workspace-glass-heading">
        <div className="invoice-header-row">
          <div className="stack-cell">
            <h1>{copy.title}</h1>
            <p className="muted">{copy.subtitle(orgName)}</p>
          </div>
          <div className="portal-empty-actions">
            {selectedOperationalJobHref ? (
              <button
                className="btn primary"
                type="button"
                onClick={() => router.push(selectedOperationalJobHref)}
              >
                {copy.openOperationalJob}
              </button>
            ) : null}
            <button
              className={
                selectedOperationalJobHref ? "btn secondary" : "btn primary"
              }
              type="button"
              disabled={!canManage}
              onClick={beginCreate}
            >
              {copy.newExpense}
            </button>
          </div>
        </div>

        <div
          className="grid three-col workspace-ledger-totals"
          style={{ marginTop: 16 }}
        >
          <article className="card" style={{ margin: 0 }}>
            <p className="mini-label">{copy.summary.expenseCount}</p>
            <h3 style={{ marginTop: 6 }}>{summary.totalCount}</h3>
          </article>
          <article className="card" style={{ margin: 0 }}>
            <p className="mini-label">{copy.summary.receiptsAttached}</p>
            <h3 style={{ marginTop: 6 }}>{summary.withReceipts}</h3>
          </article>
          <article className="card" style={{ margin: 0 }}>
            <p className="mini-label">{copy.summary.trackedSpend}</p>
            <h3 style={{ marginTop: 6 }}>
              {formatMoney(summary.total, displayLocale)}
            </h3>
          </article>
        </div>

        {notice ? (
          <p className="form-status" style={{ marginTop: 12 }}>
            {notice}
          </p>
        ) : null}
        {error ? (
          <p className="form-status" style={{ marginTop: 12 }}>
            {error}
          </p>
        ) : null}
      </section>

      <div className="job-records-grid">
        <section className="card">
          <div className="invoice-header-row">
            <div className="stack-cell">
              <h3>{copy.lookup.title}</h3>
              <p className="muted">{copy.lookup.subtitle}</p>
            </div>
          </div>

          <form
            className="filters"
            style={{ marginTop: 12 }}
            onSubmit={(event) => event.preventDefault()}
          >
            <label>
              {copy.lookup.search}
              <input
                type="search"
                value={search}
                maxLength={FINANCE_REGISTER_SEARCH_LIMIT}
                onChange={(event) => {
                  setSearch(event.currentTarget.value);
                  setPage(1);
                }}
                placeholder={copy.lookup.searchPlaceholder}
              />
            </label>
            <label>
              {copy.lookup.category}
              <select
                value={categoryFilter}
                onChange={(event) => {
                  setCategoryFilter(event.currentTarget.value);
                  setPage(1);
                }}
              >
                <option value="">{copy.lookup.allCategories}</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </label>
            <details className="expense-job-filter" open={Boolean(jobFilter)}>
              <summary>{copy.lookup.job}</summary>
              <label>
                {referenceCopy.job}
                <input
                  type="search"
                  value={jobReferenceQuery}
                  maxLength={SCOPED_REFERENCE_QUERY_LIMIT}
                  onChange={(event) =>
                    setJobReferenceQuery(event.currentTarget.value)
                  }
                />
              </label>
              {referenceStatus(jobReference)}
              <label>
                {copy.lookup.job}
                <select
                  value={jobFilter}
                  onChange={(event) => {
                    const id = event.currentTarget.value;
                    setPickedFilterJob(
                      filterJobOptions.find((option) => option.id === id) ??
                        null,
                    );
                    setJobFilter(id);
                    setPage(1);
                  }}
                >
                  <option value="">{copy.lookup.allJobs}</option>
                  {jobFilter &&
                  !filterJobOptions.some((job) => job.id === jobFilter) ? (
                    <option value={jobFilter}>
                      {referenceCopy.selectedJob}
                    </option>
                  ) : null}
                  {filterJobOptions.map((job) => (
                    <option key={job.id} value={job.id}>
                      {formatJobReferenceLabel(job)}
                    </option>
                  ))}
                </select>
              </label>
            </details>
          </form>

          <div className="table-shell" style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>{copy.lookup.table.date}</th>
                  <th>{copy.lookup.table.description}</th>
                  <th>{copy.lookup.table.category}</th>
                  <th>{copy.lookup.table.jobPo}</th>
                  <th>{copy.lookup.table.amount}</th>
                </tr>
              </thead>
              <tbody>
                {loadingList ? (
                  <tr>
                    <td colSpan={5}>{copy.lookup.table.loading}</td>
                  </tr>
                ) : expenses.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      {deferredSearch.trim() || categoryFilter || jobFilter
                        ? displayLocale.startsWith("es")
                          ? "Ningún gasto coincide con estos filtros."
                          : "No expenses match these filters."
                        : copy.lookup.table.empty}
                    </td>
                  </tr>
                ) : (
                  expenses.map((expense) => (
                    <tr key={expense.id}>
                      <td>{expense.expenseDate.slice(0, 10)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn secondary"
                          aria-pressed={selectedExpenseId === expense.id}
                          onClick={() => {
                            setSelectedExpenseId(expense.id);
                            setSelectedExpense(expense);
                            setForm(applyExpenseToForm(expense));
                            editorHeading.current?.focus();
                          }}
                        >
                          {expense.description}
                        </button>
                        <div className="muted">
                          {expense.vendorName || copy.lookup.table.noVendor}
                        </div>
                      </td>
                      <td>{expense.category}</td>
                      <td>
                        {expense.job
                          ? formatJobReferenceLabel(expense.job)
                          : copy.lookup.table.noJob}
                        {expense.purchaseOrder ? (
                          <div className="muted">
                            {expense.purchaseOrder.poNumber}
                          </div>
                        ) : null}
                      </td>
                      <td>{formatMoney(expense.amount, displayLocale)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <FinanceRegisterControls
            page={pagination}
            loading={loadingList}
            onPage={setPage}
            label={
              displayLocale.startsWith("es")
                ? "Páginas de gastos"
                : "Expense pages"
            }
            locale={displayLocale}
          />
        </section>

        <section className="card">
          <div className="invoice-header-row">
            <div className="stack-cell">
              <h3 ref={editorHeading} tabIndex={-1}>
                {selectedExpenseId
                  ? copy.editor.editTitle
                  : copy.editor.addTitle}
              </h3>
              <p className="muted">{copy.editor.subtitle}</p>
            </div>
          </div>

          {loadingReferences ? (
            <p className="form-status">{copy.editor.loading}</p>
          ) : null}

          <div className="auth-form" style={{ marginTop: 12 }}>
            <div className="grid two-col">
              <label>
                {copy.editor.expenseDate}
                <input
                  type="date"
                  value={form.expenseDate}
                  onChange={(event) =>
                    updateForm("expenseDate", event.currentTarget.value)
                  }
                  disabled={!canManage}
                />
              </label>
              <label>
                {copy.editor.category}
                <input
                  list="expense-category-options"
                  value={form.category}
                  onChange={(event) =>
                    updateForm("category", event.currentTarget.value)
                  }
                  disabled={!canManage}
                />
                <datalist id="expense-category-options">
                  {categories.map((category) => (
                    <option key={category} value={category} />
                  ))}
                </datalist>
              </label>
            </div>

            <div className="grid two-col">
              <div className="stack-cell">
                <label>
                  {referenceCopy.editorJob}
                  <input
                    type="search"
                    value={jobReferenceQuery}
                    maxLength={SCOPED_REFERENCE_QUERY_LIMIT}
                    disabled={!canManage}
                    onChange={(event) =>
                      setJobReferenceQuery(event.currentTarget.value)
                    }
                  />
                </label>
                {referenceStatus(jobReference)}
                <label>
                  {copy.editor.job}
                  <select
                    value={form.jobId}
                    disabled={!canManage}
                    onChange={(event) => {
                      const id = event.currentTarget.value;
                      setPickedEditorJob(
                        editorJobOptions.find((option) => option.id === id) ??
                          null,
                      );
                      updateForm("jobId", id);
                    }}
                  >
                    <option value="">{copy.editor.noLinkedJob}</option>
                    {form.jobId &&
                    !editorJobOptions.some((job) => job.id === form.jobId) ? (
                      <option value={form.jobId}>
                        {referenceCopy.selectedJob}
                      </option>
                    ) : null}
                    {editorJobOptions.map((job) => (
                      <option key={job.id} value={job.id}>
                        {formatJobReferenceLabel(job)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="stack-cell">
                <label>
                  {referenceCopy.order}
                  <input
                    type="search"
                    value={orderReferenceQuery}
                    maxLength={SCOPED_REFERENCE_QUERY_LIMIT}
                    disabled={!canManage}
                    onChange={(event) =>
                      setOrderReferenceQuery(event.currentTarget.value)
                    }
                  />
                </label>
                {referenceStatus(orderReference)}
                <label>
                  {copy.editor.purchaseOrder}
                  <select
                    value={form.purchaseOrderId}
                    disabled={!canManage}
                    onChange={(event) => {
                      const id = event.currentTarget.value;
                      setPickedEditorOrder(
                        purchaseOrderOptions.find(
                          (option) => option.id === id,
                        ) ?? null,
                      );
                      updateForm("purchaseOrderId", id);
                    }}
                  >
                    <option value="">{copy.editor.noLinkedPo}</option>
                    {form.purchaseOrderId &&
                    !purchaseOrderOptions.some(
                      (order) => order.id === form.purchaseOrderId,
                    ) ? (
                      <option value={form.purchaseOrderId}>
                        {referenceCopy.selectedOrder}
                      </option>
                    ) : null}
                    {purchaseOrderOptions.map((purchaseOrder) => (
                      <option key={purchaseOrder.id} value={purchaseOrder.id}>
                        {purchaseOrder.poNumber} • {purchaseOrder.title}
                        {purchaseOrder.status === "CANCELLED"
                          ? " (Cancelled)"
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="grid two-col">
              <label>
                {copy.editor.vendor}
                <input
                  value={form.vendorName}
                  onChange={(event) =>
                    updateForm("vendorName", event.currentTarget.value)
                  }
                  disabled={!canManage}
                />
              </label>
              <label>
                {copy.editor.amount}
                <input
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(event) =>
                    updateForm("amount", event.currentTarget.value)
                  }
                  disabled={!canManage}
                />
              </label>
            </div>

            <label>
              {copy.editor.description}
              <input
                value={form.description}
                onChange={(event) =>
                  updateForm("description", event.currentTarget.value)
                }
                disabled={!canManage}
              />
            </label>

            <label>
              {copy.editor.notes}
              <textarea
                rows={3}
                value={form.notes}
                onChange={(event) =>
                  updateForm("notes", event.currentTarget.value)
                }
                disabled={!canManage}
              />
            </label>
          </div>

          <div className="portal-empty-actions" style={{ marginTop: 16 }}>
            <button
              className="btn primary"
              type="button"
              onClick={() => void saveExpense()}
              disabled={saving || !canManage}
            >
              {saving
                ? copy.editor.saving
                : selectedExpenseId
                  ? copy.editor.save
                  : copy.editor.create}
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={() => void deleteSelectedExpense()}
              disabled={saving || !selectedExpenseId || !canManage}
            >
              {copy.editor.delete}
            </button>
          </div>

          <section className="card" style={{ marginTop: 16 }}>
            <div className="invoice-header-row">
              <div className="stack-cell">
                <h3>{copy.receipt.title}</h3>
                <p className="muted">{copy.receipt.subtitle}</p>
              </div>
            </div>

            <div className="auth-form" style={{ marginTop: 12 }}>
              <label>
                {copy.receipt.image}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  disabled={!selectedExpenseId || uploadingReceipt}
                />
              </label>

              <div className="portal-empty-actions">
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => void uploadReceipt()}
                  disabled={
                    !selectedExpenseId || uploadingReceipt || !canManage
                  }
                >
                  {uploadingReceipt
                    ? copy.receipt.uploading
                    : copy.receipt.upload}
                </button>
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => void openReceipt()}
                  disabled={!selectedExpense?.receiptPhotoId}
                >
                  {copy.receipt.open}
                </button>
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => void removeReceipt()}
                  disabled={!selectedExpense?.receiptPhotoId || !canManage}
                >
                  {copy.receipt.remove}
                </button>
              </div>

              <p className="form-status">
                {selectedExpense?.receiptPhotoId
                  ? copy.receipt.attached
                  : copy.receipt.empty}
              </p>
            </div>
          </section>
        </section>
      </div>
    </div>
  );
}
