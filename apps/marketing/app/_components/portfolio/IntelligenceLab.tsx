"use client";

import { useEffect, useRef, useState } from "react";

const examples = [
  {
    label: "New inquiry",
    icon: "↗",
    input:
      "Hi! We’re looking to replace our patio in Tacoma. About 400 square feet, ideally before summer. Can someone come take a look?",
    fields: [
      ["Service", "Patio installation"],
      ["Location", "Tacoma, WA"],
      ["Scope", "Approximately 400 sq. ft."],
      ["Timing", "Before summer"],
    ],
    title: "A thoughtful first response.",
    output:
      "Thanks for reaching out! We’d love to learn more about your patio project in Tacoma. Could you share a few photos of the space and a couple of times that work for a site visit?",
    action: "Site visit · ready for your review",
    note: "Turn an unstructured request into useful details and a response your team can review.",
  },
  {
    label: "Project update",
    icon: "◎",
    input:
      "Crew notes: retaining wall base is finished. Drainage is in. Blocks arrive Thursday. Need to let the homeowner know where things stand.",
    fields: [
      ["Base preparation", "Complete"],
      ["Drainage", "Installed"],
      ["Next delivery", "Wall blocks · Thursday"],
      ["Audience", "Homeowner"],
    ],
    title: "Clear updates. Less admin.",
    output:
      "Your retaining wall is taking shape! The base preparation and drainage are complete. Wall blocks are scheduled to arrive Thursday, and we’ll share another update as installation progresses.",
    action: "Customer update · ready for your review",
    note: "Make field notes easier to turn into clear, consistent customer communication.",
  },
  {
    label: "Knowledge assistant",
    icon: "✳",
    input:
      "A customer asked what they need to do before an estimate. Our sample guide says: share the address, project photos, and preferred visit times. Site visits are by appointment.",
    fields: [
      ["Question", "Preparing for an estimate"],
      ["Source", "Sample company guide"],
      ["Needed", "Address, photos, visit times"],
      ["Policy", "Visits by appointment"],
    ],
    title: "Your knowledge. Within reach.",
    output:
      "Before your estimate, please send your project address, a few photos of the area, and your preferred visit times. We’ll coordinate an appointment for the site visit.",
    action: "Answer draft · grounded in the supplied guide",
    note: "Help your team find useful answers from the information you choose to provide.",
  },
];

export default function IntelligenceLab() {
  const [selected, setSelected] = useState(0);
  const [stage, setStage] = useState(0);
  const [running, setRunning] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const example = examples[selected];
  const clearTimers = () => timers.current.forEach(clearTimeout);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  function choose(index: number) {
    clearTimers();
    setSelected(index);
    setStage(0);
    setRunning(false);
  }
  function run() {
    clearTimers();
    setStage(1);
    setRunning(true);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    timers.current = [
      setTimeout(() => setStage(2), reduced ? 0 : 650),
      setTimeout(
        () => {
          setStage(3);
          setRunning(false);
        },
        reduced ? 0 : 1500,
      ),
    ];
  }
  return (
    <section className="atelier-intelligence pf-section" id="intelligence">
      <div className="pf-container">
        <div className="pf-section-head">
          <div>
            <p className="pf-eyebrow">THE POSSIBILITIES / AI & AUTOMATION</p>
            <h2>
              A beautiful front door.
              <br />
              <em>A smarter business behind it.</em>
            </h2>
          </div>
          <p>
            From the first inquiry to the daily details. Imagine a system that
            helps organize information, prepare responses, and keep your team
            moving.
          </p>
        </div>
        <div className="atelier-lab">
          <div className="atelier-lab-top">
            <span>
              <i /> THE TIEGUI LAB
            </span>
            <span>Interactive concept · sample data</span>
          </div>
          <div className="atelier-lab-layout">
            <div className="atelier-lab-intro">
              <span className="atelier-spark" aria-hidden="true">
                ✳
              </span>
              <h3>
                Less busywork.
                <br />
                <em>More possibility.</em>
              </h3>
              <p>
                Choose a scenario.
                <br />
                See how the pieces connect.
              </p>
              <div
                className="atelier-scenarios"
                role="group"
                aria-label="AI demo scenarios"
              >
                {examples.map((item, index) => (
                  <button
                    key={item.label}
                    aria-pressed={selected === index}
                    onClick={() => choose(index)}
                  >
                    <span aria-hidden="true">{item.icon}</span>
                    {item.label}
                    <span aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
              <p className="atelier-demo-note">
                A scripted demonstration of a possible workflow. No live AI
                request or message is sent.
              </p>
            </div>
            <div className="atelier-lab-workspace">
              <div className="atelier-flow" aria-label="Workflow progress">
                {["Understand", "Organize", "Prepare"].map((label, index) => (
                  <span
                    key={label}
                    className={stage > index ? "is-complete" : ""}
                  >
                    <b>{stage > index ? "✓" : `0${index + 1}`}</b>
                    {label}
                  </span>
                ))}
              </div>
              <div className="atelier-input">
                <div>
                  <span>01 / THE INPUT</span>
                  <span>Sample message</span>
                </div>
                <p key={selected}>{example.input}</p>
              </div>
              <div className="atelier-output-grid">
                <div
                  className={`atelier-extracted ${stage >= 2 ? "is-ready" : ""}`}
                >
                  <span className="atelier-label">02 / USEFUL DETAILS</span>
                  {stage >= 2 ? (
                    <dl>
                      {example.fields.map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <div className="atelier-placeholder">
                      <span />
                      <span />
                      <span />
                      <p>Find the details that matter.</p>
                    </div>
                  )}
                </div>
                <div
                  className={`atelier-draft ${stage >= 3 ? "is-ready" : ""}`}
                >
                  <span className="atelier-label">03 / THE NEXT STEP</span>
                  {stage >= 3 ? (
                    <>
                      <h4>{example.title}</h4>
                      <p>{example.output}</p>
                      <span className="atelier-review">✓ {example.action}</span>
                    </>
                  ) : (
                    <div className="atelier-placeholder">
                      <span />
                      <span />
                      <span />
                      <p>A useful draft. A human decision.</p>
                    </div>
                  )}
                </div>
              </div>
              <div className="atelier-run">
                <button onClick={run} disabled={running}>
                  {running
                    ? "Connecting the pieces…"
                    : stage === 3
                      ? "Run it again"
                      : "See it in action"}
                  <span aria-hidden="true">{running ? "◌" : "↗"}</span>
                </button>
                <p role="status">
                  {stage === 3
                    ? "Demo complete. Your team reviews the next step."
                    : running
                      ? stage === 1
                        ? "Reading the sample message…"
                        : "Organizing details and preparing a draft…"
                      : "One small workflow. A better way to work."}
                </p>
              </div>
            </div>
          </div>
          <div className="atelier-lab-bottom">
            <p>{example.note}</p>
            <a href="/contact">
              Imagine your system <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
        <div className="atelier-principles">
          <p>
            <span>01</span>Built around your process.
          </p>
          <p>
            <span>02</span>Connected to your tools.
          </p>
          <p>
            <span>03</span>Your team stays in control.
          </p>
        </div>
      </div>
    </section>
  );
}
