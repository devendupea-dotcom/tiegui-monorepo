"use client";

import { useEffect } from "react";
import { workspaceEdgeOpacity } from "@/lib/workspace-scroll-motion";

const cards = [
  "[data-workspace-fade]",
  ".card",
  ".today-overview",
  ".today-panel",
  ".lead-workspace-head",
  ".dashboard-kpi-grid > *",
  ".jobcal-mobile-day",
  ".jobcal-toolbar",
  ".inbox-card-head",
  ".portal-empty-state",
  ".onboarding-intro",
  ".onboarding-progress",
  ".dispatch-column",
  "section",
  "article",
].join(",");

const excluded = [
  "[data-workspace-no-fade]",
  "[role=alert]",
  "[role=alertdialog]",
  "[role=dialog]",
  "[aria-modal=true]",
  "dialog",
  ".hq-header",
  ".tone-panel.warning",
  ".tone-panel.danger",
  ".analytics-status-banner",
  ".inbox-context-drawer",
  ".dispatch-drawer",
  ".jobcal-day-panel",
  ".jobcal-modal-backdrop",
  ".revenue-workspace-backdrop",
  ".job-status-toast",
  ".quicklead-toast",
  ".portal-action-feedback",
  ".unified-inbox-thread",
  ".estimate-sales-sticky-actions",
  ".estimate-sales-decision-card",
  ".onboarding-sticky-actions",
  ".job-complete-sticky",
  ".job-detail-mobile-sticky-actions",
].join(",");

const directPanel =
  "[data-workspace-fade], .card, .today-overview, .today-panel";
const panelShell = ".inbox-card, .jobcal-shell, .onboarding-shell";

export default function WorkspaceScrollFade({ rootId }: { rootId: string }) {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root) return;
    const workspace = root;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const viewport = window.visualViewport;
    let frame = 0;
    let needsRefresh = false;
    let targets = new Set<HTMLElement>();
    let nearby = new Set<HTMLElement>();

    // Keep motion entirely in an owned CSS sheet. Adding classes or inline
    // styles to route content can race with hydration of streamed React pages.
    const stylesheet = document.createElement("style");
    stylesheet.dataset.workspaceMotionSheet = rootId;
    stylesheet.media = "screen and (prefers-reduced-motion: no-preference)";
    document.head.appendChild(stylesheet);
    const sheet = stylesheet.sheet;
    if (!sheet) {
      stylesheet.remove();
      return;
    }
    const motionSheet = sheet;
    let rules = new Map<HTMLElement, CSSStyleRule>();

    function clearRules() {
      for (let i = motionSheet.cssRules.length - 1; i >= 0; i--)
        motionSheet.deleteRule(i);
      rules = new Map();
    }

    function write(element: HTMLElement, value: string) {
      const rule = rules.get(element);
      if (rule && Number(rule.style.opacity) !== Number(value))
        rule.style.opacity = value;
    }

    function queue() {
      if (!frame && !motion.matches)
        frame = window.requestAnimationFrame(update);
    }

    const vicinity =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            (entries) => {
              for (const { target, isIntersecting } of entries) {
                const element = target as HTMLElement;
                if (!targets.has(element)) continue;
                if (isIntersecting) nearby.add(element);
                else {
                  nearby.delete(element);
                  write(element, "0");
                }
              }
              queue();
            },
            { rootMargin: "192px 0px" },
          )
        : null;

    const sizing =
      "ResizeObserver" in window ? new ResizeObserver(queue) : null;

    function refresh() {
      const busy = new Set<Element>();
      workspace.querySelectorAll(excluded).forEach((element) => {
        for (
          let node = element.parentElement;
          node && node !== workspace;
          node = node.parentElement
        )
          busy.add(node);
      });
      const eligible = Array.from(
        workspace.querySelectorAll<HTMLElement>(cards),
      ).filter(
        (element) =>
          !element.matches(panelShell) &&
          !busy.has(element) &&
          !element.closest(excluded),
      );
      const allEligible = new Set(eligible);
      const hasPanelChild = new Set<HTMLElement>();
      for (const item of eligible) {
        for (
          let outer = item.parentElement;
          outer && outer !== workspace;
          outer = outer.parentElement
        ) {
          if (allEligible.has(outer)) hasPanelChild.add(outer);
        }
      }
      const next = new Set<HTMLElement>();
      for (const item of eligible) {
        if (hasPanelChild.has(item) && !item.matches(directPanel)) continue;
        let insideSelected = false;
        for (
          let outer = item.parentElement;
          outer && outer !== workspace;
          outer = outer.parentElement
        ) {
          if (next.has(outer)) {
            insideSelected = true;
            break;
          }
        }
        if (!insideSelected) next.add(item);
      }
      for (const element of targets) {
        if (!next.has(element)) {
          vicinity?.unobserve(element);
          nearby.delete(element);
        }
      }
      for (const element of next) {
        if (!targets.has(element)) {
          vicinity?.observe(element);
          nearby.add(element);
        }
      }
      targets = next;

      const siblingIndexes = new Map<Element, number>();
      const indexedParents = new Set<Element>();
      const nextRules: Array<{
        element: HTMLElement;
        selector: string;
        previous: string;
      }> = [];
      for (const element of next) {
        const path: string[] = [];
        for (
          let node: Element | null = element;
          node && node !== workspace;
          node = node.parentElement
        ) {
          const parent = node.parentElement;
          if (!parent) break;
          if (!indexedParents.has(parent)) {
            indexedParents.add(parent);
            Array.from(parent.children).forEach((sibling, index) =>
              siblingIndexes.set(sibling, index + 1),
            );
          }
          path.unshift(`:nth-child(${siblingIndexes.get(node) ?? 1})`);
        }
        const selector = `#${CSS.escape(rootId)} > ${path.join(" > ")}:where(${cards}):not(:focus-within, :has([role="dialog"], dialog[open], [role="alert"]))`;
        nextRules.push({
          element,
          selector,
          previous: rules.get(element)?.style.opacity ?? "1",
        });
      }
      clearRules();
      for (const { element, selector, previous } of nextRules) {
        const index = motionSheet.insertRule(
          `${selector} { opacity: ${previous}; }`,
          motionSheet.cssRules.length,
        );
        const rule = motionSheet.cssRules[index];
        if (rule instanceof CSSStyleRule) rules.set(element, rule);
      }
    }

    function update() {
      frame = 0;
      if (needsRefresh) {
        needsRefresh = false;
        refresh();
      }
      const offset = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      // Read bounds first, then write opacity. The effect never changes layout.
      const changes = Array.from(nearby).map((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return { element, opacity: workspaceEdgeOpacity(top, bottom, offset, height) };
      });
      for (const { element, opacity } of changes) write(element, opacity);
    }

    function reset() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      vicinity?.disconnect();
      clearRules();
      targets = new Set();
      nearby = new Set();
    }

    function sync() {
      if (motion.matches) reset();
      else {
        needsRefresh = true;
        queue();
      }
    }

    const mutations = new MutationObserver((entries) => {
      if (
        !entries.some(
          (entry) =>
            Array.from(entry.addedNodes).some((n) => n.nodeType === 1) ||
            Array.from(entry.removedNodes).some((n) => n.nodeType === 1),
        )
      )
        return;
      needsRefresh = true;
      queue();
    });
    mutations.observe(workspace, { subtree: true, childList: true });
    sizing?.observe(workspace);
    window.addEventListener("scroll", queue, { capture: true, passive: true });
    window.addEventListener("resize", queue, { passive: true });
    viewport?.addEventListener("scroll", queue, { passive: true });
    viewport?.addEventListener("resize", queue, { passive: true });
    motion.addEventListener("change", sync);
    sync();
    return () => {
      mutations.disconnect();
      sizing?.disconnect();
      window.removeEventListener("scroll", queue, true);
      window.removeEventListener("resize", queue);
      viewport?.removeEventListener("scroll", queue);
      viewport?.removeEventListener("resize", queue);
      motion.removeEventListener("change", sync);
      reset();
      stylesheet.remove();
    };
  }, [rootId]);

  return null;
}
