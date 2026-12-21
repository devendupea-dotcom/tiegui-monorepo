import type { PortalNavLinkId } from "./portal-navigation";
import { todayActions, type TodayActionId, type TodayWorkspace } from "./today-actions";

export type TourTopic = {
  title: string;
  intro: string;
  items: {
    icon: TodayActionId | PortalNavLinkId | "all" | "preferences" | "language" | "bell" | "company" | "new" | "search";
    label: string;
    detail: string;
  }[];
};

type Item = TourTopic["items"][number];

export function tourTopics(workspace: TodayWorkspace, hq: boolean, es: boolean): TourTopic[] {
  const t = (en: string, spanish: string) => es ? spanish : en;
  const topics: TourTopic[] = [];
  const item = (icon: Item["icon"], label: string, detail: string): Item => ({ icon, label, detail });
  function chapter(title: string, intro: string, ...rows: (Item | false)[]) {
    const items = rows.filter((row): row is Item => row !== false);
    if (items.length) topics.push({ title, intro, items });
  }

  // Use the shortcuts actually offered by Today, including company-specific tool names.
  const { actions, tools } = todayActions(workspace, false);
  const ids = new Set([...actions, ...tools].map(row => row.id));
  const key = (id: PortalNavLinkId) => tools.find(tool => tool.id === id)?.labelKey;
  const desk = workspace.endeavor && !workspace.internalUser;
  const readOnly = !workspace.internalUser && workspace.role === "READ_ONLY";
  const alerts = workspace.internalUser || workspace.role === "ADMIN" || workspace.role === "OWNER";
  const all = t("All tools", "Ver todo");
  const calendar = t("Calendar", "Calendario");

  if (hq) {
    // The HQ tabs and lead search keep their English labels in both locales.
    chapter(t("Welcome to HQ", "Te damos la bienvenida a HQ"),
      t("Use the tabs at the top for Today, Leads, Companies and Calendar.",
        "Usa las pestañas superiores Today, Leads, Companies y Calendar."),
      item("today", "Today", t("Check follow-ups and new leads across companies.", "Consulta seguimientos y prospectos de todas las empresas.")),
      item("company", t("Choose company", "Elegir empresa"),
        t("Pick a company for shortcuts. Tap its name to switch.", "Elige una empresa para los accesos. Toca su nombre para cambiar.")),
      item("search", "Search leads", t("Search across companies by name, phone or email.", "Busca en todas las empresas por nombre, teléfono o correo.")));
  } else if (desk) {
    chapter(t("Welcome to Endeavor", "Bienvenido a Endeavor"),
      readOnly
        ? t("Read-only access. Use the sidebar or the top menu on your phone.",
          "Solo lectura. Usa el menú lateral o el menú superior en el móvil.")
        : t("Use the sidebar on desktop or the top menu on your phone.",
          "Usa el menú lateral en la computadora o el menú superior en el móvil."),
      ids.has("builder") && item("builder", t("Projects", "Proyectos"),
        t("Open the desk to see active projects and priorities.", "Consulta los proyectos activos y las prioridades.")),
      ids.has("jobs") && item("jobs", t("Inquiries", "Consultas"),
        t("Open an inquiry to review the buyer’s details.", "Abre una consulta para ver los datos del comprador.")),
      ids.has("calendar") && item("calendar", t("Schedule", "Calendario"),
        t("Check upcoming visits and times on the calendar.", "Consulta las próximas visitas y sus horarios.")));
  } else {
    chapter(t("Welcome to TieGui", "Te damos la bienvenida a TieGui"),
      t("Use the sidebar on desktop. On your phone, use the bottom tabs and More or the top menu.",
        "Usa el menú lateral en la computadora. En el móvil, usa las pestañas de abajo y Más o el menú superior."),
      item("today", t("Today", "Hoy"), readOnly
        ? t("Review the day’s work. Your access is read-only.", "Consulta el trabajo de hoy. Tu acceso es de solo lectura.")
        : t("Start here for today’s work and shortcuts.", "Consulta las tareas del día y los accesos rápidos.")),
      item("search", t("Find tools", "Buscar herramientas"),
        t("Use the magnifying glass to find a tool by name.", "Usa la lupa para buscar una herramienta por nombre.")),
      ids.has("schedule") && item("new", t("New", "Nuevo"),
        t("Open the menu at the top to start a job or an estimate.", "Abre el menú superior para iniciar un trabajo o un estimado.")));
  }

  if (desk) {
    chapter(t("Buyer inquiries", "Consultas de compradores"),
      t("Start from the Projects desk.", "Empieza en Proyectos."),
      ids.has("addLead") && item("addLead", t("Add inquiry", "Añadir consulta"),
        t("Record a buyer’s contact details and request.", "Anota los datos de contacto y la solicitud del comprador.")),
      tools.length > 0 && item("all", all,
        t("Show Projects, Inquiries and Schedule.", "Muestra Proyectos, Consultas y Calendario.")));
  } else {
    const buyers = key("jobs") === "buyers";
    const leads = buyers ? t("Homebuyers", "Compradores de vivienda") : t("Leads", "Prospectos");
    chapter(t("Stay in touch", "Tus contactos"),
      t("Open " + leads + " to check who needs a follow-up.", "Abre " + leads + " para ver a quién dar seguimiento."),
      ids.has("addLead")
        ? item("addLead", t("Add lead", "Agregar lead"),
          t("Start with a name. Phone and email are optional.", "Empieza con un nombre. El teléfono y el correo son opcionales."))
        : ids.has("jobs") && item("jobs", leads,
          t("Open a record to review its status and notes.", "Abre una ficha para consultar el estado y las notas.")),
      ids.has("inbox") && item("inbox", t("Inbox", "Mensajes"),
        t("Open a conversation to read the customer’s messages.", "Abre una conversación para leer los mensajes del cliente.")),
      ids.has("customers") && item("customers", t("Customers", "Clientes"),
        hq ? t("Where available, open a company’s customer list to see contact history.",
          "Si aparece, abre la lista de clientes de la empresa para ver el historial.")
          : t("Look up a customer’s contact details and history.", "Busca los datos de contacto y el historial de un cliente.")));
  }

  chapter(t("Plan your day", "Organiza tu día"),
    t("Check the calendar for open times.", "Consulta los horarios disponibles en el calendario."),
    !desk && ids.has("calendar") && item("calendar", key("calendar") === "timeline" ? t("Timeline", "Cronograma") : calendar,
      t("Pick a day to see scheduled visits and blocked time.", "Elige un día para ver las visitas y los horarios bloqueados.")),
    ids.has("schedule") && item("schedule", t("Schedule job", "Agendar trabajo"),
      t("Pick the customer, date and time for a job.", "Elige el cliente, la fecha y la hora del trabajo.")),
    ids.has("block") && item("block", t("Block time", "Bloquear tiempo"),
      t("Reserve time for a break or appointment without adding a lead.", "Reserva tiempo para un descanso o una cita sin agregar un lead.")));

  chapter(ids.has("fieldNotes") ? t("Notes and estimates", "Notas y estimados") : t("Estimates", "Estimados"),
    t("Review the scope of work and the price.", "Consulta los trabajos incluidos y el precio."),
    ids.has("fieldNotes") && item("fieldNotes", t("Scan field notes", "Escanear notas"),
      t("Take a photo. Review and correct the scanned details before saving.", "Toma una foto. Revisa y corrige los datos antes de guardar.")),
    ids.has("estimate") && item("estimate", t("New estimate", "Nuevo estimado"),
      t("Add the work, quantities and prices to a new estimate.", "Agrega trabajos, cantidades y precios al estimado.")),
    ids.has("estimates") && item("estimates", t("Estimates", "Estimados"),
      t("Find a previous estimate and check its status.", "Busca un estimado anterior y consulta su estado.")));

  chapter(t("Track payments", "Controla los pagos"),
    t("Check what’s been paid and what’s still due.", "Consulta los pagos y los saldos pendientes."),
    ids.has("invoices") && item("invoices", key("invoices") === "payments" ? t("Payments", "Pagos") : t("Invoices", "Facturas"),
      t("Open the list to check an existing invoice.", "Abre la lista para consultar una factura existente.")),
    ids.has("newInvoice") && item("newInvoice", t("New invoice", "Nueva factura"),
      t("Start a draft and review it before sending.", "Crea un borrador y revísalo antes de enviarlo.")));

  if (!desk && tools.length) {
    const builder = key("materials") === "selections";
    chapter(t("More tools for the job", "Más herramientas"),
      t("Open All tools on Today for job records and workspace settings.", "Abre Ver todo en Hoy para ver los trabajos y la configuración."),
      item("all", all, builder
        ? t("Find Selections, Purchase Orders and Expenses.", "Busca Selecciones, Órdenes de compra y Gastos.")
        : t("Find Materials, Purchase Orders and Expenses.", "Busca Materiales, Órdenes de compra y Gastos.")),
      ids.has("jobRecords") && item("jobRecords", key("jobRecords") === "buildProjects" ? t("Projects", "Proyectos") : t("Jobs", "Trabajos"),
        t("Open a job record to review the work and costs.", "Abre la ficha de un trabajo para revisar las tareas y los costos.")),
      ids.has("dispatch") && item("dispatch", key("dispatch") === "buildSchedule" ? t("Schedule", "Agenda") : t("Dispatch", "Despacho"),
        t("See who’s scheduled for each job.", "Consulta quién está asignado a cada trabajo.")));
    chapter(t("Materials and costs", "Materiales y costos"),
      t("Use these tools to track what each job needs and costs.", "Consulta lo que necesitas para cada trabajo y cuánto cuesta."),
      ids.has("materials") && item("materials", builder ? t("Selections", "Selecciones") : t("Materials", "Materiales"),
        t("Look up items and prices in the catalog.", "Busca artículos y precios en el catálogo.")),
      ids.has("purchaseOrders") && item("purchaseOrders", t("Purchase Orders", "Órdenes de compra"),
        t("Check what’s on order from suppliers.", "Consulta los pedidos a proveedores.")),
      ids.has("expenses") && item("expenses", t("Expenses", "Gastos"),
        t("Review expenses and receipts for a job.", "Revisa los gastos y recibos de cada trabajo.")));
  }

  chapter(t("Make it yours", "Personaliza la app"),
    t("Open Preferences and choose App tour to see this again.", "Abre Preferencias y elige Recorrido de la app para volver a verlo."),
    item("preferences", t("Preferences", "Preferencias"),
      t("Open the gear to change the theme and accent color.", "Toca el engranaje para cambiar el tema y el color.")),
    alerts && item("bell", t("Notifications", "Notificaciones"),
      t("Tap the bell for history. Enable optional push in the iPhone Home Screen app.", "La campana muestra avisos. En iPhone, activa push desde la app de inicio.")),
    item("language", t("Español", "English"),
      t("Tap Español at the top to switch to Spanish.", "Toca English en la parte superior para cambiar a inglés.")));
  return topics;
}
