"use client";
import { useState } from "react";

const workflows = [
  {
    label: "Inquiries",
    title: "A clear next step for every inquiry.",
    description:
      "Bring requests, customer details, and follow-up into one view. Your team knows who needs a response and what happens next.",
    columns: ["New inquiry", "In conversation", "Ready to schedule"],
    cards: [
      ["Patio estimate", "Website request", "Photos attached"],
      ["Front yard redesign", "Details reviewed", "Prepare estimate"],
      ["Retaining wall", "Estimate approved", "Confirm a date"],
    ],
  },
  {
    label: "Projects",
    title: "Keep the work and the team connected.",
    description:
      "Build a shared view of jobs, responsibilities, and progress around the way your company actually delivers its work.",
    columns: ["Planning", "In progress", "Ready for review"],
    cards: [
      ["Site preparation", "Team assigned", "Confirm materials"],
      ["Patio installation", "Work underway", "Add progress photos"],
      ["Landscape refresh", "Final walkthrough", "Customer update"],
    ],
  },
  {
    label: "Customers",
    title: "A better experience after the first yes.",
    description:
      "Give customers a simple place for project details, updates, and approvals, with the information your team needs to keep things moving.",
    columns: ["Welcome", "Updates", "Approvals"],
    cards: [
      ["Project overview", "Shared with customer", "View project details"],
      ["Progress photos", "New update available", "Open gallery"],
      ["Design selection", "Customer review", "Approve selection"],
    ],
  },
];
export default function SystemPreview() {
  const [active, setActive] = useState(0);
  const current = workflows[active];
  return (
    <div className="pf-system-interactive">
      <div
        className="pf-system-tabs"
        role="tablist"
        aria-label="Explore example workflows"
      >
        {workflows.map((flow, i) => (
          <button
            key={flow.label}
            id={`workflow-tab-${i}`}
            role="tab"
            aria-selected={active === i}
            aria-controls="workflow-panel"
            tabIndex={active === i ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(event) => {
              let next = i;
              if (event.key === "ArrowRight") next = (i + 1) % workflows.length;
              else if (event.key === "ArrowLeft")
                next = (i + workflows.length - 1) % workflows.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = workflows.length - 1;
              else return;
              event.preventDefault();
              setActive(next);
              document.getElementById(`workflow-tab-${next}`)?.focus();
            }}
          >
            {flow.label}
          </button>
        ))}
      </div>
      <div
        id="workflow-panel"
        role="tabpanel"
        aria-labelledby={`workflow-tab-${active}`}
        tabIndex={0}
      >
        <div className="pf-workspace">
          <div className="pf-workspace-top">
            <span className="pf-workspace-mark">t.</span>
            <strong>Your workspace</strong>
            <span>Example workflow</span>
            <span className="pf-avatar">Y</span>
          </div>
          <div className="pf-workspace-title">
            <div>
              <small>OVERVIEW</small>
              <h3>{current.label}</h3>
            </div>
            <span className="pf-demo-pill">Built for your team</span>
          </div>
          <p className="pf-board-hint">
            Swipe to explore the workflow <span aria-hidden="true">→</span>
          </p>
          <div
            className="pf-board"
            role="region"
            aria-label="Example workflow cards"
            tabIndex={0}
          >
            {current.columns.map((column, i) => (
              <div className="pf-board-column" key={column}>
                <div className="pf-column-title">
                  <i />
                  {column}
                  <span>1</span>
                </div>
                <div className="pf-task-card">
                  <small>0{i + 1}</small>
                  <h4>{current.cards[i][0]}</h4>
                  <p>{current.cards[i][1]}</p>
                  <div>
                    {current.cards[i][2]}
                    <span aria-hidden="true">↗</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="pf-workspace-bottom">
            <span>
              <i /> Everything in its place.
            </span>
            <span>Designed around your process</span>
          </div>
        </div>
        <div className="pf-system-caption">
          <h3>{current.title}</h3>
          <p>{current.description}</p>
        </div>
      </div>
    </div>
  );
}
