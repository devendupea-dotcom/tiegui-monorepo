"use client";
import Image from "next/image";
import LiveChat from "./LiveChat";
import { useEffect, useRef, useState } from "react";
import { industries, plannerLink } from "./scenarios";
import { portfolioProjects } from "../../content/portfolio";

export default function Showcase() {
  const [industryIndex, setIndustry] = useState(0);
  const [scenarioIndex, setScenario] = useState(0);
  const [stage, setStage] = useState(0);
  const [compact, setCompact] = useState(false);
  const [draft, setDraft] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const industry = industries[industryIndex];
  const scenario = industry.scenarios[scenarioIndex];
  const running = stage > 0 && stage < 3;
  function clear() { timers.current.forEach(clearTimeout); timers.current = []; }
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  function reset() { clear(); setStage(0); setCompact(false); setDraft(""); setReviewed(false); setCopied(false); setCopyError(false); }
  function run() {
    reset();
    const finish = () => { setDraft(scenario.draft); setStage(3); };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }
    setStage(1);
    timers.current = [setTimeout(() => setStage(2), 550), setTimeout(finish, 1150)];
  }
  function changeLength(short: boolean) { setCompact(short); setDraft(short ? scenario.shortDraft : scenario.draft); setReviewed(false); setCopied(false); }
  async function copy() {
    try { await navigator.clipboard.writeText(draft); setCopied(true); setCopyError(false); }
    catch { setCopyError(true); }
  }
  const projects = portfolioProjects.filter(p => industry.projects.includes(p.slug));
  return <div className="ai-showcase">
    <header className="ai-hero pf-container">
      <div className="ai-editorial-copy"><p className="pf-eyebrow"><span className="ai-live-dot" aria-hidden="true"/> TIEGUI / THE POSSIBILITIES STUDIO</p><h1>Less busywork.<br/><em>More business.</em></h1><p className="ai-lead">See how a custom system could turn the work piling up into something ready for your next move.</p><div className="ai-hero-actions"><a href="#live-demo" className="pf-button pf-button--dark">Try the business assistant <span aria-hidden="true">↘</span></a><span className="ai-hero-note">10 examples. 5 industries.<br/>No sign-up. Free to try.</span></div><div className="ai-hero-caption"><span>DESIGNED AROUND YOUR DAY</span><span>BUILT BY DEVEN / TIEGUI SOLUTIONS</span></div></div>
      <aside className="ai-blueprint" aria-label="Illustrative workflow from message to reviewed draft"><div className="ai-blueprint-heading"><span>THE WORK, REIMAGINED</span><span>FIG. 01</span></div><div className="ai-blueprint-orbit" aria-hidden="true"><svg viewBox="0 0 400 400"><circle cx="200" cy="200" r="175"/><circle cx="200" cy="200" r="125"/><path d="M25 200h350M200 25v350"/><circle className="ai-orbit-traveler" cx="200" cy="25" r="5"/></svg><span>✳</span></div><div className="ai-floating-note ai-floating-note--input"><span>01 / THE MESSAGE</span><p>“Can you help with<br/>our project?”</p><b aria-hidden="true">↗</b></div><div className="ai-floating-note ai-floating-note--output"><span>02 / A HEAD START</span><p>Details organized.<br/>Reply prepared.</p><div><i aria-hidden="true">✓</i> Ready for your review</div></div><div className="ai-blueprint-footer"><span>INPUT → CLARITY → YOUR NEXT MOVE</span><span aria-hidden="true">↘</span></div></aside>
    </header>
    <div className="ai-studio-strip pf-container"><span>YOUR BUSINESS HAS ITS OWN RHYTHM.</span><p>Your systems should keep up.</p><a href="#try-it" aria-label="Explore industry examples">↓</a></div>
    <LiveChat />
    <section id="try-it" className="ai-lab pf-container" aria-labelledby="lab-heading">
      <div className="ai-section-top"><div><p className="pf-eyebrow">01 / FIND YOUR EVERYDAY TASK</p><h2 id="lab-heading">Where would you use it?</h2></div><p className="ai-disclosure"><span aria-hidden="true">◈</span> Example demonstration<br/><small>Prepared scenarios. No live AI call or message is sent.</small></p></div>
      <div className="ai-industries" role="group" aria-label="Choose your industry">{industries.map((item,i)=><button key={item.id} aria-pressed={industryIndex===i} onClick={()=>{reset();setIndustry(i);setScenario(0);}}><span className="ai-industry-number" aria-hidden="true">0{i+1}</span><strong>{item.label}</strong><b aria-hidden="true">↗</b></button>)}</div>
      <div className="ai-workbench" key={industry.id+scenario.id}>
        <div className="ai-bench-header"><div><span className="ai-small">{industry.label}</span><h3>{industry.promise}</h3></div><div className="ai-scenario-switch" role="group" aria-label="Choose an example">{industry.scenarios.map((item,i)=><button key={item.id} aria-pressed={scenarioIndex===i} onClick={()=>{reset();setScenario(i);}}>{item.label}</button>)}</div></div>
        <div className="ai-bench-body">
          <article className="ai-source"><div className="ai-panel-heading"><span>01 / THE EVERYDAY INPUT</span><span aria-hidden="true">↙</span></div><p className="ai-source-label">{scenario.source}</p><blockquote>{scenario.input}</blockquote><div className="ai-source-bottom"><p>{scenario.task}</p><button className="pf-button pf-button--dark" onClick={run} disabled={running}>{running ? "Playing the example…" : stage===3 ? "Replay this example ↻" : "Show me the result ↗"}</button></div></article>
          <div className="ai-result" aria-busy={running}>
            <div className="ai-panel-heading"><span>02 / THE USEFUL OUTPUT</span><span className="ai-output-status">{stage===3 ? "Draft ready" : running ? "Example in progress" : "Waiting to begin"}</span></div>
            <div className="ai-flow" aria-label="Example progress">{["Organize","Spot the gaps","Prepare a draft"].map((label,i)=><span key={label} className={stage>i ? "complete" : ""}><b>{stage>i ? "✓" : i+1}</b>{label}</span>)}</div>
            {stage===0 ? <div className="ai-empty"><span aria-hidden="true">✳</span><h4>A better starting point.</h4><p>See the useful details, the unanswered questions, and a draft your team can make their own.</p><div aria-hidden="true" className="ai-skeleton"><i/><i/><i/></div></div> : <>
              <dl className="ai-facts">{scenario.facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              {stage>=2 && <div className="ai-gaps"><h4>Still needs a person</h4><ul>{scenario.missing.map(item=><li key={item}>{item}</li>)}</ul></div>}
              {stage===3 && <div className="ai-draft"><div className="ai-draft-top"><h4>Your starting draft</h4><div role="group" aria-label="Draft length"><button aria-pressed={!compact} onClick={()=>changeLength(false)}>Detailed</button><button aria-pressed={compact} onClick={()=>changeLength(true)}>Concise</button></div></div><label className="ai-edit-label" htmlFor="example-draft">Edit the example to see how review could work</label><textarea id="example-draft" rows={7} maxLength={2000} value={draft} onChange={e=>{setDraft(e.target.value);setReviewed(false);setCopied(false);}}/><p className="ai-review-note">{scenario.review}</p><div className="ai-draft-actions"><button className="ai-review-button" disabled={!draft.trim()} onClick={()=>setReviewed(!reviewed)} aria-pressed={reviewed}>{reviewed ? "✓ Marked reviewed in this demo" : "Mark draft reviewed"}</button><button className="ai-copy-button" onClick={copy} disabled={!draft.trim()}>{copied ? "Copied ✓" : "Copy draft"}</button></div><p className="ai-local-note" role="status">{copyError ? "Copy is unavailable here. Select the draft text to copy it manually." : reviewed ? "Review recorded for this example only. Nothing has been sent." : "Your edits stay on this page. Switching examples resets them."}</p></div>}
            </>}
            <p className="ai-live-status" role="status">{stage===1 ? "Showing the details from the sample…" : stage===2 ? "Highlighting missing information…" : stage===3 ? "Example complete. Edit the draft, or try another task." : "Choose a task, then show the result."}</p>
          </div>
        </div>
        <div className="ai-bench-footer"><div><span className="ai-small">WHAT THIS COULD CHANGE</span><p>{scenario.result}</p></div><a href={plannerLink(industry,scenario)} className="pf-button pf-button--dark">Plan this for my business ↗</a></div>
      </div>
    </section>
    <section className="ai-upgrade pf-container" aria-labelledby="upgrade-heading"><div className="ai-upgrade-card"><div><p className="ai-small">THE DEMO IS THE STARTING POINT</p><h2 id="upgrade-heading">You’ve seen the example.<br/><em>Now imagine it working for you.</em></h2><p>While you’re on a job, with a client, or closing up for the day, the next inquiry could already be organized and a thoughtful reply ready for your review.</p><p>Upgrade to a live AI system built around your business and connected to the tools you use. Less starting from scratch. More time for the work people hire you to do.</p><a className="pf-button" href={plannerLink(industry,scenario)}>Let’s build your system ↗</a><small>We’ll confirm the right workflow, integrations, and ongoing costs with you before building.</small></div><aside aria-label="What changes with a live system"><span className="ai-small">FROM TRYING IT TO USING IT</span><div><span>Here in the showcase</span><strong>A prepared example.</strong><p>Explore the idea. See what a useful result could look like.</p></div><div><span>Built for your business</span><strong>Your information. Your workflow.</strong><p>Work from approved business information, prepare useful drafts, and keep your team in control of what gets sent.</p></div><p className="ai-upgrade-close">What could your team get back if this was one less thing on their list?</p></aside></div></section>
    <section className="ai-build pf-container"><div><p className="pf-eyebrow">02 / FROM EXAMPLE TO YOUR BUSINESS</p><h2>Useful starts with<br/><em>knowing your process.</em></h2><p>A real implementation would use your approved information, fit the tools you work in, and give your team a clear point to review the output.</p><a className="pf-text-link" href={plannerLink(industry,scenario)}>Map your version ↗</a><p style={{marginTop:16}}><a className="pf-text-link" href="/systems">Explore custom systems ↗</a></p></div><ol><li><span>01</span><div><h3>Choose one task worth fixing.</h3><p>Find the repeated work that slows your team down. Start with a clear input and an output you can check.</p></div></li><li><span>02</span><div><h3>Build around your information.</h3><p>Your service area, policies, tone, and workflow. Confirm integrations and any running costs before building.</p></div></li><li><span>03</span><div><h3>Test it before relying on it.</h3><p>Review examples, catch missing details, and measure usefulness. People approve quotes, appointments, and messages.</p></div></li></ol></section>
    <section className="ai-proof pf-container"><div className="ai-section-top"><div><p className="pf-eyebrow">03 / THE WEBSITES BEHIND THE WORK</p><h2>Start with a strong foundation.</h2></div><p>Related websites we’ve built. The demonstrations above are concepts, not claims that these clients use AI.</p></div><div className="ai-projects">{projects.map(project=><a href={project.url} target="_blank" rel="noopener noreferrer" key={project.slug}><div><Image unoptimized src={project.image} alt={`${project.name} website preview`} loading="lazy" width={800} height={500}/></div><span>{project.category} / WEB DESIGN</span><h3>{project.name}<b aria-hidden="true">↗</b></h3></a>)}</div></section>
    <section className="ai-faq pf-container"><p className="pf-eyebrow">A FEW STRAIGHT ANSWERS</p>{[
      ["Is this running live AI?","The chat above uses live AI when connected. The ten workflow examples below it are prepared demonstrations. Neither sends messages or makes real bookings."],
      ["Could you build this for my business?","We can scope a version around your process. Feasibility depends on your tools, information, and review needs. The planner carries your chosen example into a brief we can discuss."],
      ["Would a real system have ongoing costs?","Yes, a live system is an upgrade from this free demonstration. AI, messaging, hosting, and connected tools may have ongoing costs. We’ll scope your version and confirm the setup and running costs before you commit."],
      ["Will it automatically decide who is a good customer?","The goal is to collect useful project details and surface missing information. Your team decides whether the service, scope, location, and timing fit. These examples do not score people or automatically reject inquiries."],
    ].map(([q,a])=><details key={q}><summary>{q}<span aria-hidden="true">+</span></summary><p>{a}</p></details>)}</section>
    <section className="ai-last pf-container"><span className="ai-small">YOUR BUSINESS. YOUR VERSION.</span><h2>Which task would you<br/><em>take off your plate first?</em></h2><a href={plannerLink(industry,scenario)} className="pf-button pf-button--dark">Build my project brief ↗</a><p>No contact details needed to explore your plan.</p></section>
  </div>;
}
