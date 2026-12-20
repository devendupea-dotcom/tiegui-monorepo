import type { CalendarAccessRole } from "@prisma/client";
import { isBuilderWorkspace, resolvePortalNavSections } from "./portal-navigation";
import { buildWorkspaceHref } from "./workspace-tools";

export type TodayWorkspace = {
  orgId: string;
  portalVertical: string;
  internalUser: boolean;
  endeavor: boolean;
  role: CalendarAccessRole;
  allowWorkerLeadCreate?: boolean;
};

export const createPaths = {
  schedule: "/app/calendar?quickAction=schedule",
  block: "/app/calendar?quickAction=block",
  estimate: "/app/estimates?create=1",
  newInvoice: "/app/invoices?create=1#create-invoice",
  fieldNotes: "/app/field-notes",
};

const paths = {
  ...createPaths,
  addLead: "/app?quickAdd=1",
  invoices: "/app/invoices",
  inbox: "/app/inbox",
  calendar: "/app/calendar",
  jobs: "/app/jobs",
  builder: "/app/builder",
};
export type TodayActionId = keyof typeof paths;

export const managerActions: TodayActionId[] = [
  "addLead", "schedule", "estimate", "fieldNotes", "block", "newInvoice", "invoices",
];

export function todayActionHref(id: TodayActionId, workspace: TodayWorkspace, mobile: boolean) {
  const path = id === "addLead" && workspace.endeavor && !workspace.internalUser
    ? "/app/builder?quickAdd=1"
    : paths[id];
  return buildWorkspaceHref(path, { orgId: workspace.orgId, mobile });
}

export function todayActions(workspace: TodayWorkspace, mobile: boolean) {
  const { role, internalUser, orgId, endeavor } = workspace;
  const manager = internalUser || role === "OWNER" || role === "ADMIN";
  const staffDesk = endeavor && !internalUser;
  const context = { orgId, mobile };
  const scoped = (path: string) => buildWorkspaceHref(path, context);
  const canAddLead = manager || (role === "WORKER" && workspace.allowWorkerLeadCreate !== false);
  const primary: TodayActionId[] = manager
    ? managerActions
    : staffDesk ? ["builder", "jobs", "calendar"]
    : role === "READ_ONLY" ? ["inbox", "jobs", "calendar"]
    : [canAddLead ? "addLead" : "calendar", "schedule", "estimate", canAddLead ? "fieldNotes" : "jobs",
       "block", "inbox", "invoices"];

  const sections = resolvePortalNavSections({
    ...workspace, endeavorWorkspace: staffDesk, endeavorOrgId: endeavor ? orgId : null,
  });
  const builder = isBuilderWorkspace(workspace);
  const visible = new Set<string>(["today", "fieldNotes", ...primary]);
  const actions = primary.map(id => ({ id, href: todayActionHref(id, workspace, mobile) }));
  const tools = sections.flatMap(section => section.links)
    .filter(link => !visible.has(link.id))
    .map(link => ({
      id: link.id, href: scoped(link.href),
      labelKey: builder && link.builderLabelKey ? link.builderLabelKey : link.labelKey,
    }));
  return { actions, tools };
}
