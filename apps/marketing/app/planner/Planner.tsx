"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { buildQuestions, buildPlan, readPlannerInput, makeBrief, type Business, type Answer, type Questions, type Plan } from "../../lib/planner";
import { CHAT_HANDOFF_KEY, readChatHandoff } from "../../lib/chat-handoff";
import { industries as demoIndustries } from "../ai-demo/scenarios";
const empty: Business = { company: "", industry: "", challenge: "", website: "", tools: "", volume: "", budget: "", timing: "" };
const industries = ["Landscaping & trades", "Auto services", "Real estate", "Therapy & coaching", "Professional services", "Retail & hospitality", "Something else"];
type ServicePath = "website" | "content" | "systems";
const paths = { website: { label: "Website", price: "A tailored website · scope and investment agreed together" }, content: { label: "Content creation", price: "A tailored content plan · deliverables and investment agreed together" }, systems: { label: "Systems & AI", price: "Custom scope · setup and ongoing costs agreed first" } };
const stages = ["Your business", "The details", "Your priorities", "Your blueprint"];
export default function Planner({ enabled }: { enabled: boolean }) {
  const [servicePath, setServicePath] = useState<ServicePath>("website");
  const [decision, setDecision] = useState("");
  const [business, setBusiness] = useState<Business>(empty);
  const [pendingChat, setPendingChat] = useState<Partial<Business> | null>(null);
  const [demoChoice, setDemoChoice] = useState<{ industry: string; challenge: string; label: string } | null>(null);
  const [questions, setQuestions] = useState<Questions | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [brief, setBrief] = useState("");
  const [ready, setReady] = useState(false);
  const [sent, setSent] = useState(false);
  const [emailNotified, setEmailNotified] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [showBrief, setShowBrief] = useState(false);
  const [websiteTrap, setWebsiteTrap] = useState("");
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [consent, setConsent] = useState(false);
  const formTop = useRef<HTMLHeadingElement>(null);
  const outputTop = useRef<HTMLHeadingElement>(null);
  const restored = useRef(false);
  const submissionId = useRef("");
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
    let previous: Business = empty;
    try {
      const saved = sessionStorage.getItem("tiegui-planner-v1");
      if (saved) {
        const x = JSON.parse(saved);
        if (x.business && Object.keys(empty).every(k => typeof x.business[k] === "string") && x.savedAt > Date.now() - 86400000) {
          previous = x.business;
          setBusiness(previous);
        }
      }
    } catch { /* Storage may be disabled. */ }
    const params = new URLSearchParams(window.location.search);
    const path = params.get("path");
    if (path === "website" || path === "content" || path === "systems") setServicePath(path);
    if (path === "website" && params.get("from") === "chat") {
      try {
        const chat = readChatHandoff(sessionStorage.getItem(CHAT_HANDOFF_KEY));
        sessionStorage.removeItem(CHAT_HANDOFF_KEY);
        if (chat?.challenge) {
          if (Object.keys(empty).some(key => previous[key as keyof Business].trim())) {
            setPendingChat(chat);
          } else {
            setBusiness({ ...empty, ...chat });
          }
        }
      } catch { /* A draft is optional when the browser blocks storage. */ }
    }
    const selectedIndustry = demoIndustries.find(item => item.id === params.get("demo"));
    const selectedScenario = selectedIndustry?.scenarios.find(item => item.id === params.get("scenario"));
    if (selectedIndustry && selectedScenario) {
      setDemoChoice({ industry: selectedIndustry.planner, challenge: selectedScenario.handoff, label: `${selectedIndustry.label} / ${selectedScenario.label}` });
      setBusiness(current => current.challenge.trim() ? current : { ...current, industry: selectedIndustry.planner, challenge: selectedScenario.handoff });
    }
    restored.current = true; setReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    try { sessionStorage.setItem("tiegui-planner-v1", JSON.stringify({ business, savedAt: Date.now() })); } catch { /* Planning still works without storage. */ }
  }, [business]);
  useEffect(() => {
    if (!ready) return;
    if (step === 3) outputTop.current?.focus(); else if (step > 0) formTop.current?.focus();
  }, [step, ready]);
  function update(key: keyof Business, value: string) { setBusiness(b => ({ ...b, [key]: value })); }
  function reset() {
    if (!window.confirm("Clear your answers and generated plan?")) return;
    setPendingChat(null);
    setDecision(""); setBusiness(empty); setQuestions(null); setAnswers([]); setPlan(null); setBrief(""); setStep(0); setError(""); setSent(false); setShowBrief(false); setContact({ name: "", email: "", phone: "" }); setConsent(false);
    try { sessionStorage.removeItem("tiegui-planner-v1"); } catch { /* Optional storage. */ }
  }
  async function generate(action: "questions" | "plan") {
    if (busy || !enabled) return;
    setBusy(true); setError("");
    try {
      const input = readPlannerInput({ action, business, answers, websiteTrap });
      const json = { data: action === "questions" ? (servicePath === "content" ? { understanding: "Let’s shape a content plan around your audience, your material, and your capacity.", questions: [{ question: "Who do you want to reach, and what should they do next?", hint: "Your ideal customer, main service, and the next action." }, { question: "What content do you already have, and where do you want to post?", hint: "Photos, videos, Instagram, Facebook, or a fresh start." }, { question: "What can we capture during a shoot?", hint: "Projects, your team, demonstrations, or customer stories with permission." }] } : servicePath === "systems" ? { understanding: "Let’s identify one useful workflow to improve before adding tools or AI.", questions: [{ question: "Which task takes the most time, and what triggers it?", hint: "For example: a quote request arrives, then someone copies it into a spreadsheet." }, { question: "Which tools and information would this system need?", hint: "Your CRM, email, forms, scheduling tools, or files. No passwords or private customer details." }, { question: "What should happen automatically, and what needs your approval?", hint: "Describe a useful outcome and where a person should stay in control." }] } : buildQuestions(input.business)) : buildPlan(input.business, input.answers) };
      if (action === "questions") {
        setQuestions(json.data as Questions); setAnswers((json.data as Questions).questions.map((q: { question: string }) => ({ question: q.question, answer: "" }))); setStep(1);
      } else {
        let draft = json.data as Plan;
        if (servicePath === "content") draft = { ...draft, title: `${business.company}: your content direction`, summary: "A content plan to discuss with Deven, based on your goals, audience, and available material.", headline: "Show the work. Make the next step clear.", subheading: business.challenge, callToAction: "Ask about working together", pages: [{ title: "Show your work", purpose: "Project highlights and before-and-after stories with permission." }, { title: "Explain your service", purpose: "Short videos that answer the questions customers ask." }, { title: "Introduce the people", purpose: "Team and process stories that help customers understand your business." }], workflow: [{ title: "Plan", detail: "Agree on topics, platforms, deliverables, and shoot schedule.", humanReview: true }, { title: "Create", detail: "Capture material and prepare edits and captions.", humanReview: true }, { title: "Approve & publish", detail: "You approve content before it is scheduled on agreed channels.", humanReview: true }, { title: "Review", detail: "Review inquiries and useful engagement to guide the next month.", humanReview: true }], assumptions: ["Confirm the number of posts, videos, revisions, and shoot duration before quoting.", "Paid ads are separate. No audience or revenue outcome is guaranteed."], priorities: [{ title: "Set the content scope", reason: "Agree on what will be delivered each month.", phase: "First" }, { title: "Build a reusable content bank", reason: "Make consistent publishing practical.", phase: "Next" }, { title: "Improve from actual response", reason: "Review what brings relevant inquiries.", phase: "Later" }], successMeasures: ["Relevant inquiries from your content", "Clicks to contact or booking pages", "Consistent delivery of agreed content"] };
        setPlan(draft); setBrief(`Service: ${paths[servicePath].label}\nDecision role: ${decision}\n` + makeBrief(business, answers, draft)); setShowBrief(false); setSent(false); setConsent(false); setStep(3);
      }
    } catch (e) { setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "The request took too long. Your answers are safe—please try again."); }
    finally { setBusy(false); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([brief], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "tiegui-project-brief.txt"; link.click(); URL.revokeObjectURL(url);
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); if (sending || sent) return;
    if (!consent) { setSendError("Please check the agreement above before sending your brief."); return; }
    if (!brief.trim() || brief.length > 2700) { setShowBrief(true); setSendError("Please review your brief and keep it under 2,700 characters."); return; }
    setSending(true); setSendError("");
    try {
      submissionId.current ||= crypto.randomUUID();
      const r = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...contact, company: business.company, challenge: business.challenge, plannerBrief: brief, submissionId: submissionId.current, smsConsent: false, sourcePath: "/planner", pageTitle: "Project planner", servicePath, projectBudget: business.budget, projectTiming: business.timing, decisionRole: decision, attribution: { funnel_path: servicePath }, websiteTrap }), signal: AbortSignal.timeout(40000) });
      const result = await r.json(); if (!r.ok || !result.ok) throw new Error(result.error || "Your brief could not be saved. Please try again.");
      setEmailNotified(result.emailNotificationSent === true); setSent(true);
    } catch (e) { setSendError(e instanceof Error ? e.message : "Could not send your brief. Please try again."); }
    finally { setSending(false); }
  }
  return <div className="planner pf-container">
    <header className="planner-heading"><p className="pf-eyebrow"><span className="planner-live-dot" /> THE TIEGUI PROJECT PLANNER</p><h1>Your business.<br/><em>Let’s map what’s next.</em></h1><p>Tell us what needs to work better. Get a website direction, a practical workflow, and a plan you can actually discuss.</p><div className="planner-benefits"><span>No contact details to start</span><span>Built around your answers</span><span>Yours to keep</span></div></header>
    <aside className="planner-demo-link" hidden={servicePath !== "systems"}><div><span className="pf-eyebrow">SEE THE POSSIBILITIES</span><h2>What could AI do for your business?</h2><p>Try a customer inquiry, a project update, or a listing draft. See the input, the result, and where you stay in control.</p></div><a className="pf-button pf-button--dark" href="/ai-demo">Explore the interactive examples ↗</a></aside>
    {pendingChat && step === 0 && (
      <div className="planner-example-context">
        <strong>You already have a draft in this tab.</strong>
        <p>Keep your answers or start a new draft with your chat notes.</p>
        <button type="button" className="planner-secondary" onClick={() => setPendingChat(null)}>Keep my draft</button>
        <button type="button" className="planner-secondary" onClick={() => {
          setBusiness({ ...empty, ...pendingChat });
          setPendingChat(null);
        }}>Use my chat notes</button>
      </div>
    )}
    {demoChoice && step === 0 && <div className="planner-example-context"><strong>Your example: {demoChoice.label}</strong><p>Use this workflow as a starting point for your project. Your existing answers are kept unless you choose to replace the goal.</p><button type="button" className="planner-secondary" onClick={()=>{setBusiness(current=>({...current,industry:demoChoice.industry,challenge:demoChoice.challenge}));setDemoChoice(null);}}>Use this example as my goal</button></div>}
    {!enabled && <div className="planner-unavailable" role="status"><strong>The live planner is temporarily unavailable.</strong><p>You can still explore what we build or talk through your project directly with Deven.</p><a className="pf-text-link" href="/contact">Start a conversation ↗</a></div>}
    <nav className="planner-progress" aria-label="Planning progress">{stages.map((title, i) => <div key={title} aria-current={i === step ? "step" : undefined} className={i <= step ? "is-current" : ""}><span>{i < step ? "✓" : `0${i + 1}`}</span><b>{title}</b></div>)}</nav>
    {step < 3 ? <div className="planner-workspace">
      <section className="planner-form-card" aria-busy={busy}>
        <div className="planner-card-top"><span>STEP {step + 1} OF 3</span><button type="button" className="planner-text-button" onClick={reset} disabled={busy}>Start fresh</button></div>
        <h2 tabIndex={-1} ref={formTop}>{["Start with your business.", "A little more context.", "Keep it realistic."][step]}</h2>
        <form onSubmit={e => { e.preventDefault(); if (step === 0) void generate("questions"); else if (step === 1) setStep(2); else void generate("plan"); }}>
          <fieldset disabled={busy || !enabled}>
            <div className="planner-honeypot" aria-hidden="true"><label>Leave empty<input tabIndex={-1} autoComplete="off" value={websiteTrap} onChange={e => setWebsiteTrap(e.target.value)} /></label></div>
            {step === 0 && <>
              <label>What would you like to build?<select value={servicePath} onChange={e=>setServicePath(e.target.value as ServicePath)}>{Object.entries(paths).map(([key,path])=><option value={key} key={key}>{path.label}</option>)}</select><small>{paths[servicePath].price}</small></label>
              <label>Business name<input required minLength={2} maxLength={120} value={business.company} onChange={e => update("company",e.target.value)} placeholder="Your business" autoComplete="organization" /></label>
              <label>What kind of business?<select required value={business.industry} onChange={e => update("industry",e.target.value)}><option value="">Choose your industry</option>{industries.map(i => <option key={i}>{i}</option>)}</select></label>
              <label>What needs to work better?<textarea required minLength={20} maxLength={1500} rows={5} value={business.challenge} onChange={e => update("challenge",e.target.value)} placeholder="We do great work, but our website doesn’t show it. I miss calls on jobs and spend evenings chasing quote requests…" /><small>Tell us about your services and the problem. Please leave out private customer information.</small></label>
              <label>Current website <span>(optional)</span><input maxLength={200} value={business.website} onChange={e => update("website",e.target.value)} placeholder="yourbusiness.com" /><small>For context only. This planner does not scan your website.</small></label>
              <p className="planner-privacy">Recommendations use industry-specific planning rules in your browser. No paid AI or credits. Business answers are saved in this tab for up to 24 hours. Nothing is submitted to Deven until you choose to send it. <a href="/privacy">Privacy policy</a></p>
            </>}
            {step === 1 && <>
              <p className="planner-understanding">{questions?.understanding}</p>
              {answers.map((a, i) => <label key={a.question}>{a.question}<textarea required maxLength={600} rows={3} value={a.answer} onChange={e => setAnswers(v => v.map((x,j) => j === i ? { ...x, answer: e.target.value } : x))} placeholder={questions?.questions[i].hint} /><small>You can say “not sure yet.”</small></label>)}
            </>}
            {step === 2 && <>
              <label>Tools you already use <span>(optional)</span><input maxLength={400} value={business.tools} onChange={e => update("tools",e.target.value)} placeholder="Email, spreadsheets, Jobber, a CRM, or none yet" /></label>
              <label>How many inquiries come in?<select value={business.volume} onChange={e => update("volume",e.target.value)}><option value="">Choose, or leave unknown</option>{["Just getting started","Fewer than 10 per month","10–50 per month","50–200 per month","More than 200 per month","Not sure yet"].map(i=><option key={i}>{i}</option>)}</select></label>
              <div className="planner-field-pair"><label>Your role in this project<select required value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose your role</option>{["Owner / decision maker","Planning with the decision maker","Researching for my team"].map(x=><option key={x}>{x}</option>)}</select></label><label>Budget comfort zone<select required value={business.budget} onChange={e=>update("budget",e.target.value)}><option value="">Choose a range</option>{(servicePath === "content" ? ["$750/month + separately billed shoots","$1,500/month including up to 3 shoots","Help me scope it"] : ["Under $1,000","$1,000–$3,000","$3,000–$7,500","$7,500+","Help me scope it"]).map(i=><option key={i}>{i}</option>)}</select></label><label>Ideal timing<select required value={business.timing} onChange={e=>update("timing",e.target.value)}><option value="">Choose timing</option>{["As soon as practical","Within 1–3 months","3–6 months","Just exploring"].map(i=><option key={i}>{i}</option>)}</select></label></div>
              <p className="planner-privacy">These are planning preferences, not a quote or booking. Deven will confirm scope, pricing, and availability with you.</p>
            </>}
            <div className="planner-form-actions">{step > 0 && <button className="planner-secondary" type="button" onClick={()=>setStep(step-1)}>← Back</button>}<button className="pf-button pf-button--dark" type="submit">{busy ? "Working on your answers…" : step === 2 ? "Build my blueprint ↗" : step === 0 ? "Find my next steps ↗" : "Set my priorities →"}</button></div>
          </fieldset>
        </form>
        {busy && <div className="planner-loading" role="status"><span />{step === 0 ? "Preparing your industry questions…" : "Designing your website direction and connecting the workflow…"}<small>Putting your plan together.</small></div>}
        {error && <div className="planner-error" role="alert">{error} <a href="/contact">Contact Deven directly</a></div>}
      </section>
      <aside className="planner-preview-board" aria-label="Your planning canvas">
        <div className="planner-board-header"><span>YOUR PLANNING CANVAS</span><span className="planner-live-dot" /></div>
        <h3>{business.company || "Your business, reimagined."}</h3><p>{business.industry || "A clear starting point. Not another blank page."}</p>
        <div className="planner-mini-browser"><div><i/><i/><i/><span>{paths[servicePath].label.toUpperCase()} DIRECTION</span></div><h4>{business.company ? `A better first impression for ${business.company}.` : "A clear plan for your next step."}</h4><p>{business.challenge ? "Your goals will shape the scope, priorities, and next steps." : "Your direction and priorities will take shape here."}</p><span className="planner-placeholder-bar"/><span className="planner-placeholder-bar short"/></div>
        <ol className="planner-canvas-flow"><li><span>01</span><div><strong>Understand the business</strong><p>{step > 0 ? "Your goals are captured." : "Start with what matters to you."}</p></div></li><li><span>02</span><div><strong>Connect the moving parts</strong><p>Website, inquiries, and daily work.</p></div></li><li><span>03</span><div><strong>Choose a practical first step</strong><p>A phased plan you can review.</p></div></li></ol>
        <p className="planner-board-note">Your personalized recommendations appear after the final step. Built from industry playbooks and your priorities, with your answers included for Deven’s review.</p>
      </aside>
    </div> : plan && <section className="planner-result">
      <div className="planner-result-top"><div><p className="pf-eyebrow">YOUR BLUEPRINT / PLANNING DRAFT</p><h2 ref={outputTop} tabIndex={-1}>{plan.title}</h2><p>{plan.summary}</p></div><div className="planner-result-actions"><button className="planner-secondary" onClick={()=>setStep(2)}>Edit answers</button><button className="pf-button pf-button--dark" onClick={download}>Download brief ↓</button></div></div>
      <p className="planner-draft-note">A direction to discuss, not a finished website or active system. Deven reviews feasibility, pricing, and timing before any commitment.</p>
      <div className="planner-blueprint-grid">
        <article className="planner-website"><div className="planner-panel-label">01 / {servicePath === "content" ? "YOUR CONTENT DIRECTION" : "YOUR WEBSITE CONCEPT"}</div><div className="planner-concept-nav"><b>{business.company}</b><span>Proposed direction</span></div><div className="planner-concept-hero"><span>{business.industry}</span><h3>{plan.headline}</h3><p>{plan.subheading}</p><span className="planner-concept-cta">{plan.callToAction} ↗</span></div><div className="planner-pages">{plan.pages.map((page,i)=><div key={i}><span>0{i+1}</span><div><h4>{page.title}</h4><p>{page.purpose}</p></div></div>)}</div></article>
        <article className="planner-workflow"><div className="planner-panel-label">02 / YOUR PROPOSED WORKFLOW</div><h3>From interest to next step.</h3><ol>{plan.workflow.map((w,i)=><li key={i} style={{animationDelay:`${i*100}ms`}}><span>{i+1}</span><div><h4>{w.title}</h4><p>{w.detail}</p>{w.humanReview&&<small>Human review</small>}</div></li>)}</ol></article>
      </div>
      <section className="planner-priorities"><p className="pf-eyebrow">03 / BUILD IN THE RIGHT ORDER</p><h3>Start where it matters.</h3><div>{plan.priorities.map((p,i)=><article key={i}><span>{p.phase}</span><h4>{p.title}</h4><p>{p.reason}</p></article>)}</div></section>
      <div className="planner-review-grid">{[["Better inquiry questions",plan.qualification],["What we need to confirm",plan.assumptions],["How to measure progress",plan.successMeasures]].map(([title,items])=><section key={title as string}><h3>{title as string}</h3><ul>{(items as string[]).map((s,i)=><li key={i}>{s}</li>)}</ul></section>)}</div>
      <section className="planner-handoff"><div><p className="pf-eyebrow">YOUR PLAN. YOUR NEXT MOVE.</p><h3>Make it a conversation.</h3><p>Review the concise brief below. Send it to Deven with your contact details, or keep the download and think it over.</p><button className="planner-secondary" onClick={()=>setShowBrief(!showBrief)} aria-expanded={showBrief} aria-controls="planner-brief">{showBrief ? "Hide editable brief" : "Review & edit the brief"}</button><button className="planner-text-button" onClick={download}>Download instead ↓</button></div>
        {sent ? <div className="planner-success" role="status"><span>✓</span><h4>Your brief is saved.</h4><p>{emailNotified ? "It’s saved in TieGui’s inquiry system, and an email notification has been sent to Deven." : "It’s saved in TieGui’s inquiry system for Deven to review."} Keep your downloaded copy for reference.</p><a href="/work">Explore more work ↗</a></div> : <form onSubmit={submit}><fieldset disabled={sending}><label>Your name<input required maxLength={120} autoComplete="name" value={contact.name} onChange={e=>setContact({...contact,name:e.target.value})}/></label><label>Email<input required type="email" maxLength={160} autoComplete="email" value={contact.email} onChange={e=>setContact({...contact,email:e.target.value})}/></label><label>Phone<input required type="tel" maxLength={40} autoComplete="tel" placeholder="Include your area code" value={contact.phone} onChange={e=>setContact({...contact,phone:e.target.value})}/><small>Enter a complete number with area code.</small></label><label className="planner-consent"><input required type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>I’ve reviewed my brief and agree to share it and my contact details with TieGui about this project. This does not opt me into marketing texts.</span></label><button className="pf-button pf-button--dark" disabled={sending}>{sending ? "Saving your brief…" : "Send my brief to Deven ↗"}</button></fieldset>{sendError&&<p role="alert" className="planner-error">{sendError}</p>}</form>}
        <div id="planner-brief" className="planner-brief" hidden={!showBrief}><label>Your editable project brief (condensed from the plan)<textarea rows={18} maxLength={2700} value={brief} onChange={e=>{setBrief(e.target.value);setConsent(false);}} disabled={sent}/><small>{brief.length.toLocaleString()} / 2,700 characters. This text is what will be sent and downloaded. Edits here do not change the visual draft above.</small></label>{brief.length>2700&&<p role="alert">Please shorten your brief to 2,700 characters before sending.</p>}</div>
      </section>
      <button className="planner-text-button" onClick={reset}>Clear this plan and start fresh</button>
    </section>}
  </div>;
}
