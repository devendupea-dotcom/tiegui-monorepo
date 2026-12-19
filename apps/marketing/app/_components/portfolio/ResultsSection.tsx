
export default function ResultsSection() {
  return (
<section id="results" className="pf-section pf-results">
          <div className="pf-container">
            <div className="pf-section-head">
              <div>
                <p className="pf-eyebrow">02 / BEYOND THE DESIGN</p>
                <h2>
                  Designed to impress.
                  <br />
                  <em>Built to make a difference.</em>
                </h2>
              </div>
            </div>
            <article className="pf-cesar">
              <div className="pf-cesar-video">
                <p className="pf-eyebrow">HEAR IT FROM CESAR</p>
                <iframe
                  src="https://www.instagram.com/reel/DYC7Oq3AAIH/embed/"
                  title="Cesar’s client story — Instagram reel by @devenadupea"
                  loading="lazy"
                  allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                  allowFullScreen
                />
                <a href="https://www.instagram.com/reel/DYC7Oq3AAIH/" target="_blank" rel="noopener noreferrer">
                  Watch on Instagram <span aria-hidden="true">↗</span>
                </a>
              </div>
              <div className="pf-cesar-story">
                <p className="pf-eyebrow">CLIENT SPOTLIGHT / CESAR</p>
                <p className="pf-big-result">$10K–$15K</p>
                <p className="pf-result-period">
                  in the first month and a half
                </p>
                <div className="pf-result-rule" />
                <div className="atelier-result-journey">
                  <span>Discover the work</span>
                  <i aria-hidden="true">→</i>
                  <span>Build trust</span>
                  <i aria-hidden="true">→</i>
                  <span>Start a conversation</span>
                </div>
                <h3>
                  A better website.
                  <br />A clearer path to real work.
                </h3>
                <p>
                  For Cesar at Velocity Landscapes, the website brings the
                  quality of his work into focus and makes the next step simple:
                  see the projects, understand the services, and request an
                  estimate.
                </p>
                <div className="pf-result-tags">
                  <span>Website design</span>
                  <span>Project proof</span>
                  <span>Estimate requests</span>
                </div>
                <a
                  className="pf-text-link"
                  href="https://www.velocitylandscapes.com"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Explore Velocity’s website <span aria-hidden="true">↗</span>
                </a>
              </div>
            </article>
            <article className="pf-verns">
              <div>
                <p className="pf-eyebrow">VERN’S TRANSMISSION</p>
                <h3>
                  A steady flow of
                  <br />
                  new inquiries.
                </h3>
                <a
                  href="https://vernstransmissionservice.com"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Explore the website ↗
                </a>
              </div>
              <dl>
                <div>
                  <dt>1+</dt>
                  <dd>leads per day, on average</dd>
                </div>
                <div>
                  <dt>$0</dt>
                  <dd>in ad spend over three months</dd>
                </div>
              </dl>
              <p className="pf-verns-context">
                Just over one lead per day with no ad spend over the last three months, as
                reported by the business. Updated September 2026.
              </p>
            </article>
          </div>
        </section>
  );
}
