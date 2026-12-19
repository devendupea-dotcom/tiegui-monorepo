import SystemPreview from "./SystemPreview";

export default function SystemsSection() {
  return (
<section id="systems" className="pf-section pf-systems">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">03 / BEHIND THE WEBSITE</p>
                <h2>
                  Your business doesn’t
                  <br />
                  come in a template.
                  <br />
                  <em>Your tools shouldn’t either.</em>
                </h2>
              </div>
              <div>
                <p>
                  I build custom systems around how your company works. A better
                  way to manage inquiries. A simpler estimate process. A place
                  for customers to see what’s happening.
                </p>
                <a className="pf-text-link" href="/contact">
                  Talk through your workflow <span aria-hidden="true">↗</span>
                </a>
              </div>
            </div>
            <SystemPreview />
            <div id="what-i-build" className="pf-capabilities">
              <article>
                <span>01</span>
                <h3>Give customers confidence.</h3>
                <p>
                  Real project photos, clear services, and a polished experience
                  that help the right customers see why they should choose you.
                </p>
              </article>
              <article>
                <span>02</span>
                <h3>Set expectations early.</h3>
                <p>
                  Explain your process, service area, and what a good fit looks
                  like before someone reaches out. Fewer surprises on both
                  sides.
                </p>
              </article>
              <article>
                <span>03</span>
                <h3>Start better conversations.</h3>
                <p>
                  Ask about the project, timing, and budget up front. Custom
                  forms and AI-assisted follow-up can help your team focus on
                  inquiries that fit your business.
                </p>
              </article>
            </div>
          </div>
        </section>
  );
}
