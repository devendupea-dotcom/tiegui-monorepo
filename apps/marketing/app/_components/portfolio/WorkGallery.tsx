"use client";

import { useState } from "react";
import Image from "next/image";
import ProjectPreview from "./ProjectPreview";
import {
  portfolioFilters,
  portfolioProjects,
  portfolioSections,
  type PortfolioFilter,
} from "../../../content/portfolio";

type Project = (typeof portfolioProjects)[number];
function ProjectCard({ project, wide }: { project: Project; wide: boolean }) {
  return (
    <article className={`pf-project${wide ? " pf-project--wide" : ""}`}>
      <ProjectPreview project={project} className={`pf-project-image pf-project-image--${project.color}`}>
        <div className="pf-browser">
          <div className="pf-browser-bar">
            <i />
            <i />
            <i />
            <span>{project.domain}</span>
            <span aria-hidden="true">↗</span>
          </div>
          <Image
            src={project.image}
            alt={`${project.name} website homepage`}
            width={1280}
            height={720}
            sizes={
              wide
                ? "(max-width: 760px) 90vw, 55vw"
                : "(max-width: 760px) 90vw, 44vw"
            }
          />
        </div>
        <span className="pf-project-open">
          Preview project <span aria-hidden="true">↗</span>
        </span>
      </ProjectPreview>
      <div className="pf-project-info">
        <div className="pf-project-heading">
          <div>
            <p>{project.category}</p>
            <h4>
              <a href={project.url} target="_blank" rel="noopener noreferrer">
                {project.name}
              </a>
            </h4>
          </div>
          <span aria-hidden="true">↗</span>
        </div>
        <p className="pf-project-description">{project.description}</p>
        <ul className="pf-tags" aria-label={`${project.name} project features`}>
          {project.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      </div>
    </article>
  );
}

export default function WorkGallery() {
  const [filter, setFilter] = useState<PortfolioFilter>("All work");
  const sections = portfolioSections.filter(
    (section) => filter === "All work" || section.label === filter,
  );
  const count = portfolioProjects.filter(
    (project) => filter === "All work" || project.category === filter,
  ).length;
  return (
    <>
      <div
        className="pf-filters"
        role="group"
        aria-label="Filter portfolio by industry"
      >
        {portfolioFilters.map((item) => (
          <button
            type="button"
            key={item}
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
          >
            {item}
            <span>
              {item === "All work"
                ? portfolioProjects.length
                : portfolioProjects.filter(
                    (project) => project.category === item,
                  ).length}
            </span>
          </button>
        ))}
      </div>
      <p className="pf-sr-only" role="status">
        Showing {count} projects in {sections.length}{" "}
        {sections.length === 1 ? "industry" : "industries"}
      </p>
      <div className="pf-industry-sections">
        {sections.map((section) => {
          const projects = portfolioProjects
            .filter((project) => project.category === section.label)
            .sort(
              (a, b) =>
                Number(a.slug === "endeavor") - Number(b.slug === "endeavor"),
            );
          return (
            <section
              className="pf-industry"
              id={`work-${section.id}`}
              aria-labelledby={`work-${section.id}-title`}
              key={section.id}
            >
              <div className="pf-industry-heading">
                <div>
                  <p className="pf-eyebrow">
                    {String(portfolioSections.indexOf(section) + 1).padStart(
                      2,
                      "0",
                    )}{" "}
                    / {projects.length}{" "}
                    {projects.length === 1 ? "WEBSITE" : "WEBSITES"}
                  </p>
                  <h3 id={`work-${section.id}-title`}>{section.title}</h3>
                </div>
                <p>{section.description}</p>
              </div>
              <div className="pf-work-grid">
                {projects.map((project, index) => (
                  <ProjectCard
                    key={project.slug}
                    project={project}
                    wide={
                      projects.length % 2 === 1 && index === projects.length - 1
                    }
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {filter === "All work" && (
        <a className="pf-industry-cta" href="/contact">
          <span>YOUR INDUSTRY. YOUR OWN IDENTITY.</span>
          <strong>Let’s build something that feels like you.</strong>
          <span className="pf-industry-cta-arrow" aria-hidden="true">
            ↗
          </span>
        </a>
      )}
    </>
  );
}
