"use client";

import { useEffect } from "react";

export default function StudioMotion() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 },
    );
    const targets = document.querySelectorAll(
      ".pf-section-head, .pf-industry-heading, .pf-cesar, .pf-verns, .pf-capabilities article, .pf-about-grid, .pf-process-grid article, .atelier-lab",
    );
    targets.forEach((target) => {
      target.classList.add("studio-reveal");
      observer.observe(target);
    });
    const showAll = () =>
      targets.forEach((target) => target.classList.add("is-revealed"));
    reduced.addEventListener("change", showAll);
    return () => {
      observer.disconnect();
      reduced.removeEventListener("change", showAll);
      targets.forEach((target) => target.classList.remove("studio-reveal"));
    };
  }, []);
  return null;
}
