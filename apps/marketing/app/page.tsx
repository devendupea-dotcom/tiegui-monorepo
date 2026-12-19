import SmsDemo from "./_components/SmsDemo";
import "./sms-demo.css";
import ProjectPreview from "./_components/portfolio/ProjectPreview";
import Image from "next/image";
import type { Metadata } from "next";
import SiteHeader from "./_components/SiteHeader";
import SiteFooter from "./_components/SiteFooter";

import StudioMotion from "./_components/portfolio/StudioMotion";
import { portfolioProjects } from "../content/portfolio";
import "./portfolio.css";
import "./home-ai.css";
import "./home-studio.css";
import "./home-premium.css";
import "./vibrant.css";

export const metadata: Metadata = {
  title: "Websites Built for Better Inquiries | TieGui Solutions",
  description:
    "Websites built to attract the right customers, set clear expectations, and turn interest into qualified inquiries. Web design and custom systems by Deven at TieGui Solutions.",
};
const faqs = [
  {
    q: "Can you just build my website?",
    a: "Yes. We can start with a website or redesign. If you need custom tools or connected workflows later, we can scope those around your next priorities.",
  },
  {
    q: "What do you mean by a custom system?",
    a: "A tool built around a specific part of your business, such as tracking inquiries, preparing estimates, organizing projects, or sharing updates with customers. We start with your process and decide which features will be useful.",
  },
  {
    q: "How much does a project cost?",
    a: "Every project is shaped around your goals, design, content, and features. We discuss the right scope together and agree on an investment before building begins.",
  },
  {
    q: "Will I work directly with you?",
    a: "Yes. I’m Deven, the founder and builder behind TieGui Solutions. You work with me through planning, design, development, and launch.",
  },
];

export default function HomePage() {
  return (
    <div className="tg-site pf-site tg-home">
      <a className="pf-skip" href="#main-content">
        Skip to content
      </a>
      <SiteHeader />
      <StudioMotion />
      <main id="main-content">
        <section id="story" className="hs-hero"><div className="pf-container"><div className="hs-topline"><span>INDEPENDENT DESIGN & DEVELOPMENT</span><span>DEVELOPED BY DEVEN / WASHINGTON</span></div><div className="hs-hero-grid"><div className="hs-hero-copy"><p className="pf-eyebrow">TIEGUI SOLUTIONS</p><h1>A website.<br/>A system.<br/><em>Built to work.</em></h1><p>Turn interest into inquiries. Then track your customers, follow up, and manage the work—with a website and systems built around your business.</p><div className="hs-actions"><a className="pf-button" href="#proof">See the work ↘</a><a className="pf-text-link" href="#start">Find your starting point ↗</a></div><div className="hs-signature"><span aria-hidden="true">✳</span><p>Your website. Your customer journey.<br/>One builder, from first visit to follow-up.</p></div></div><div className="hs-composition" aria-label="Selected websites built by TieGui">{["endeavor","cherry"].map((slug,i)=>{const project=portfolioProjects.find(p=>p.slug===slug)!;return <ProjectPreview className={`hs-window hs-window--${i}`} project={project} key={slug}><div className="hs-window-bar"><span>{project.domain}</span><span aria-hidden="true">↗</span></div><Image src={project.image} alt={`${project.name} website preview`} width={1280} height={720} sizes="(max-width:760px) 85vw, 45vw" priority={i===0}/><div className="hs-window-label"><span>{project.category}</span><strong>{project.name}</strong></div></ProjectPreview>})}<span className="hs-composition-note">REAL CLIENTS. DISTINCT IDEAS.<br/>CLICK A PROJECT TO EXPLORE.</span><span className="hs-coordinate" aria-hidden="true">01 / {String(portfolioProjects.length).padStart(2, "0")}</span></div></div><div className="hs-bottomline"><span>WEBSITES & INQUIRIES</span><span>CUSTOMER TRACKING</span><span>FOLLOW-UP & SYSTEMS</span><a href="#proof">KEEP EXPLORING ↓</a></div></div></section>
        <section id="start" className="hs-funnel pf-section"><div className="pf-container"><div className="pf-section-head"><div><p className="pf-eyebrow">CHOOSE YOUR NEXT STEP</p><h2>What needs to<br/><em>work better?</em></h2></div><p>Start with a website, improve how you manage customers, or connect both. Work directly with Deven to build a clearer path from first visit to follow-up.</p></div><div className="hs-paths"><a href="/planner?path=website"><span>01 / WEBSITE</span><h3>A website people<br/>take seriously.</h3><p>Show your work, explain your services, and make reaching out easier.</p><strong>Built around your business <small>Design, content, and features shaped to your goals</small></strong><b>Plan my website ↗</b></a><a href="/planner?path=content"><span>02 / CONTENT</span><h3>Keep your business<br/>in the picture.</h3><p>Editing, posting, and strategy—with content that shows what makes you worth choosing.</p><strong>A considered content plan <small>Strategy, production, and delivery scoped together</small></strong><b>Plan my content ↗</b></a><a href="/planner?path=systems"><span>03 / SYSTEMS & AI</span><h3>Give your team<br/>time back.</h3><p>Track inquiries and customers, organize follow-up, and connect the tools you already use.</p><strong>Quoted to scope <small>Setup and ongoing costs agreed first</small></strong><b>Map my system ↗</b></a></div><p className="hs-path-note">No contact details to begin. Review your plan before sending it to Deven.</p></div></section>
        <section id="proof" className="pf-section pf-work">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">01 / THE WORK</p>
                <h2>
                  Your business has a story.
                  <br />
                  <em>Make it worth exploring.</em>
                </h2>
              </div>
              <p>
                A few recent launches. Each shaped around the business, the people, and the next customer.
              </p>
            </div>
            <div className="pf-featured-grid">
              {["velocity", "cherry", "endeavor", "comiks"].map(slug => portfolioProjects.find(project => project.slug === slug)!).map(project => (
                <ProjectPreview className="pf-featured-card" project={project} key={project.slug}>
                  <Image src={project.image} alt={`${project.name} website`} width={1280} height={720} sizes="(max-width: 760px) 90vw, 60vw" />
                  <div className="hs-project-meta"><span>{project.category} / WEBSITE DESIGN</span><h3>{project.name} <span aria-hidden="true">↗</span></h3><p>{project.specialty}</p></div>
                </ProjectPreview>
              ))}
            </div>
            <a className="pf-text-link pf-section-link" href="/work">Explore all {portfolioProjects.length} websites <span aria-hidden="true">↗</span></a>
          </div>
        </section>
        <section id="results" className="hs-results pf-section"><div className="pf-container">
          <div className="hs-results-heading"><p className="pf-eyebrow">THE PEOPLE BEHIND THE RESULTS</p><h2>Good work.<br/><em>Real momentum.</em></h2><p>A website is only the beginning.<br/>Hear what came next for Cesar.</p></div>
          <div className="hs-results-layout"><div className="hs-film"><div className="hs-film-label"><span>CLIENT FILM / 01</span><span>VELOCITY LANDSCAPES</span></div><iframe src="https://www.instagram.com/reel/DYC7Oq3AAIH/embed/" title="Cesar’s client story — Velocity Landscapes" loading="lazy" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen/><a href="https://www.instagram.com/reel/DYC7Oq3AAIH/" target="_blank" rel="noopener noreferrer">Watch Cesar’s story on Instagram ↗</a></div>
          <div className="hs-results-stories"><article className="hs-result-main"><p className="pf-eyebrow">CESAR / VELOCITY LANDSCAPES</p><strong>$10K–$15K</strong><p className="hs-result-caption">In the first month and a half.</p><h3>The work deserves<br/>to be seen.</h3><p>A project-led website that shows the craftsmanship and gives customers a clear way to request an estimate.</p><a className="pf-text-link" href="/results">Explore the client story ↗</a></article><article className="hs-result-secondary"><p className="pf-eyebrow">VERN’S TRANSMISSION</p><div className="hs-result-numbers"><div><strong>1+</strong><span>lead per day</span></div><div><strong>$0</strong><span>ad spend</span></div></div><p>A steady flow of inquiries over three months.</p></article><p className="hs-result-source">Figures reported by the businesses. Vern’s results updated September 2026.</p></div></div>
        </div></section>
        <section id="intelligence" className="hs-services pf-container"><div><p className="pf-eyebrow">WHAT WE CAN BUILD</p><h2>Good design.<br/><em>Useful connections.</em></h2><p>Start with a website. Add the tools that make sense for how you work.</p></div><div className="hs-service-list"><a href="/work"><span>01</span><div><h3>Websites with a clear purpose.</h3><p>Your work, your services, and a straightforward way to get in touch.</p></div><b aria-hidden="true">↗</b></a><a href="/systems"><span>02</span><div><h3>Systems shaped around your day.</h3><p>Organize inquiries, project details, estimates, and customer updates.</p></div><b aria-hidden="true">↗</b></a><a href="/ai-demo"><span>03</span><div><h3>AI you can actually picture using.</h3><p>Try ten practical examples. See what a live upgrade could prepare for you.</p></div><b aria-hidden="true">↗</b></a></div></section>


        <section id="ai-upgrade" className="home-ai"><div className="pf-container"><div className="home-ai-panel"><div className="home-ai-copy"><p className="pf-eyebrow">THE NEXT LAYER OF YOUR BUSINESS</p><h2>Your website opens the door.<br/><em>Give it a system<br/>that keeps things moving.</em></h2><p>Another inquiry. Another follow-up. Another evening catching up. A live AI upgrade could help prepare the work before it reaches your desk.</p><div className="home-ai-actions"><a className="pf-button" href="/ai-demo#live-demo">Try the business assistant <span aria-hidden="true">↗</span></a><a className="pf-text-link" href="/planner">Plan your upgrade ↗</a></div><p className="home-ai-note">Built around your information and tools. Your team reviews what gets sent. Setup and ongoing costs agreed before building.</p></div><div className="home-ai-preview" aria-label="Illustrative live AI workflow"><div className="home-ai-preview-top"><span>YOUR BUSINESS / CONNECTED</span><span className="home-ai-preview-badge">Upgrade concept</span></div><div className="home-ai-message"><span>01 / AN INQUIRY COMES IN</span><p>“We want to redo our patio. Where do we start?”</p></div><div className="home-ai-connector" aria-hidden="true"><i/><i/><i/></div><div className="home-ai-prepared"><div><span className="home-ai-star" aria-hidden="true">✳</span><span>02 / THE SYSTEM PREPARES</span></div><h3>A better starting point.<br/>Already on your desk.</h3><ul><li>Project details organized</li><li>Missing information highlighted</li><li>A thoughtful reply drafted</li></ul><div className="home-ai-review"><span aria-hidden="true">✓</span> Your review. Your decision.</div></div><p className="home-ai-preview-note">Illustrative workflow. Explore prepared examples without AI credits.</p></div><div className="home-ai-use-cases"><span>BUILT FOR THE WORK YOU DO</span><p>Customer inquiries</p><p>Project updates</p><p>Listing drafts</p><p>Practice administration</p></div></div></div></section>
        {process.env.SMS_DEMO_ENABLED === "true" && <SmsDemo enabled siteKey={process.env.NEXT_PUBLIC_SMS_DEMO_TURNSTILE_SITE_KEY || ""} />}
        <section id="owner" className="pf-section pf-home-owner"><div className="pf-container">
          <Image src="/images/deven-portrait.jpg" alt="Deven, founder of TieGui Solutions" width={1035} height={1555} sizes="(max-width: 760px) 90vw, 32vw" />
          <div><p className="pf-eyebrow">MEET DEVEN</p><h2>One person.<br/><em>Every detail.</em></h2><p>You work directly with me, from our first conversation to launch. Design, development, and tools that make sense for your business.</p><a className="pf-text-link" href="/about">Meet your builder ↗</a></div>
        </div></section>
        <section className="pf-section pf-faq" id="questions">
          <div className="pf-container pf-faq-grid">
            <div>
              <p className="pf-eyebrow">A FEW GOOD QUESTIONS</p>
              <h2>
                Before we
                <br />
                <em>get started.</em>
              </h2>
            </div>
            <div>
              {faqs.map((faq) => (
                <details key={faq.q}>
                  <summary>
                    {faq.q}
                    <span aria-hidden="true">+</span>
                  </summary>
                  <p>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
        <section id="start-project" className="pf-close">
          <div className="pf-container">
            <p className="pf-eyebrow">YOUR NEXT CHAPTER STARTS HERE</p>
            <h2>
              Let’s make
              <br />
              <em>it yours.</em>
              <span aria-hidden="true">↗</span>
            </h2>
            <div className="pf-close-bottom">
              <p>
                A website you’re proud to share.
                <br />
                Systems that make the day a little easier.
              </p>
              <a className="pf-button pf-button--light" href="/contact">
                Tell me about your project <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
