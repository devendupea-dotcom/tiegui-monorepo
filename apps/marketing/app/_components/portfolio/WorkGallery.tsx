"use client";

import { useState } from "react";
import Image from "next/image";
import { portfolioFilters, portfolioProjects, type PortfolioFilter } from "../../../content/portfolio";

export default function WorkGallery() {
  const [filter, setFilter] = useState<PortfolioFilter>("All work");
  const projects = portfolioProjects.filter((project) => filter === "All work" || project.category === filter);
  return (
    <>
      <div className="pf-filters" role="group" aria-label="Filter portfolio">
        {portfolioFilters.map((item) => <button type="button" key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}{item === "All work" && <span>{portfolioProjects.length}</span>}</button>)}
      </div>
      <p className="pf-sr-only" role="status">Showing {projects.length} projects</p>
      <div className="pf-work-grid">
        {projects.map((project) => (
          <article className="pf-project" key={project.slug}>
            <a className={`pf-project-image pf-project-image--${project.color}`} href={project.url} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${project.name} website (opens in a new tab)`}>
              <div className="pf-browser">
                <div className="pf-browser-bar"><i /><i /><i /><span>{project.domain}</span><span aria-hidden="true">↗</span></div>
                <Image src={project.image} alt={`${project.name} website homepage`} width={1280} height={720} sizes="(max-width: 760px) 90vw, 44vw" />
              </div>
              <span className="pf-project-open">Explore website <span aria-hidden="true">↗</span></span>
            </a>
            <div className="pf-project-heading"><div><p>{project.category}</p><h3><a href={project.url} target="_blank" rel="noopener noreferrer">{project.name}</a></h3></div><span aria-hidden="true">↗</span></div>
            <p className="pf-project-description">{project.description}</p>
            <ul className="pf-tags" aria-label={`${project.name} project features`}>{project.tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>
          </article>
        ))}
        {filter === "All work" && <a className="pf-next-project" href="/contact"><span>THE NEXT ONE COULD BE YOURS</span><div>Your business.<br />Your own<br /><em>kind of website.</em></div><p>Tell me what you have in mind <span aria-hidden="true">↗</span></p></a>}
      </div>
    </>
  );
}
