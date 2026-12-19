import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");

test("preferences open in the viewport top layer rather than under the middle toolbar button", () => {
  const component = read("app/workspace-preferences.tsx");
  const css = read("workspace-design.css");
  assert.match(component, /panel\.showModal\(\)/);
  assert.match(component, /<dialog[\s\S]*aria-labelledby=/);
  assert.match(component, /onKeyDown=\{trapDialogFocus\}/);
  assert.match(component, /onClose=\{\(\) => \{\s*setOpen\(false\);\s*trigger\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(component, /closeButton\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(css, /\.workspace-preferences-panel \{\s*position: fixed;[\s\S]*max-height: min\(560px, 85dvh\)/);
  assert.match(css, /inset-block: auto max\(10px, env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.workspace-preferences-body \{[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain/);
  assert.doesNotMatch(css, /\.workspace-preferences-panel \{\s*position: absolute/);
});

test("compact labels keep phone actions readable and keep the full accessible name", () => {
  const layout = read("app/layout.tsx");
  const add = read("app/quick-add-lead-button.tsx");
  const tools = read("app/workspace-tool-search.tsx");
  const css = read("workspace-design.css");
  assert.match(layout, /label=\{endeavorBrand[^\n]*: quickAddButtonLabel\}\s+compactLabel=\{endeavorBrand[^\n]*"Inquiry"[^\n]*: t\("buttons.addLead"\)\}/);
  assert.match(add, /aria-label=\{compactLabel \? label : undefined\}/);
  assert.match(add, /workspace-toolbar-label-short">\{compactLabel\}/);
  assert.match(tools, /aria-label=\{copy.search\}/);
  assert.match(tools, /searchShort: "Tools"/);
  assert.match(tools, /searchShort: "Buscar"/);
  assert.match(css, /\.portal-shell:not\(:has\(\[data-mobile-quick-add\]\)\)\s+\.portal-topbar-actions:has\(> \.portal-quick-add-btn\) \{/);
  assert.match(css, /\.workspace-preferences-trigger \{[^}]*min-height: 44px/);
  assert.match(css, /\.portal-shell \.workspace-tool-trigger \{\s*min-height: 44px/);
});

test("appearance choices and Add Lead workspace guard are unchanged", () => {
  const prefs = read("app/workspace-preferences.tsx");
  const add = read("app/quick-add-lead-button.tsx");
  assert.match(prefs, /<ThemeToggle accountId=\{accountId\}/);
  assert.match(prefs, /<AccentPicker key=\{accountId\} accountId=\{accountId\}/);
  assert.doesNotMatch(prefs, /LocaleToggle|data-initials|daily-avatar/);
  assert.match(add, /if \(!canOpen\) \{\s*return null/);
  assert.match(add, /onClick=\{\(event\) => openModal\(event.currentTarget\)\}/);
});

test("the portal and HQ put a one-tap language switch beside the preferences gear", () => {
  for (const file of ["app/layout.tsx", "hq/layout.tsx"]) {
    const header = read(file);
    assert.match(header, /<LocaleToggle quickSwitch \/>\}?\s*<WorkspacePreferences accountId=\{user.id\} \/>/);
    assert.doesNotMatch(header, /initials=|daily-avatar/);
  }
  const prefs = read("app/workspace-preferences.tsx");
  assert.match(prefs, /className="workspace-preferences-trigger"[\s\S]*aria-label=\{title\}[\s\S]*<svg/);
  const css = read("daily-workspace.css");
  // More in the bottom dock uses the same button class as the embedded top menu.
  assert.doesNotMatch(css, /[.]daily-header:has\([.]mobile-portal-menu-btn\) [.]daily-language-switch span/);
  const language = read("app/locale-toggle.tsx");
  assert.match(language, /className="daily-language-switch"/);
  assert.match(language, /locale === "en" \? "es" : "en"/);
  assert.match(language, /onClick=\{\(\) => applyLocale\(target\)\}/);
  assert.match(language, /target === "es" \? "Español" : "English"/);
  assert.match(language, /if \(!setLocalePersistence\(nextLocale\)\)/);
});
