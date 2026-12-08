import portrait from "../../dashboard/assets/images/ingo-dube-souza.png";
import "../../dashboard/assets/author-card.css";
import { tr } from "./i18n";
import type { Language } from "./types";

export function AuthorCard({ language }: { language: Language }) {
  return <section className="author-section" aria-labelledby="author-name">
    <div className="author-card">
      <img className="author-portrait" src={portrait} width="128" height="128" loading="lazy" alt={tr(language, "author.portrait_alt")} />
      <div className="author-copy">
        <p className="author-label">{tr(language, "author.created_by")}</p>
        <h2 id="author-name">{tr(language, "author.name")}</h2>
        <div className="author-credentials">
          <p>{tr(language, "author.education")} <strong>{tr(language, "author.university")}</strong></p>
          <p>{tr(language, "author.role")} <strong>{tr(language, "author.employer")}</strong></p>
        </div>
        <blockquote lang="en">{tr(language, "author.quote")}</blockquote>
        <div className="author-links">
          <a href="https://github.com/ingodube" target="_blank" rel="noopener noreferrer">{tr(language, "author.github")} <span aria-hidden="true">↗</span><span className="sr-only">{tr(language, "author.new_tab")}</span></a>
          <a href="https://www.linkedin.com/in/ingo-dube-ab5b68234/" target="_blank" rel="noopener noreferrer">{tr(language, "author.linkedin")} <span aria-hidden="true">↗</span><span className="sr-only">{tr(language, "author.new_tab")}</span></a>
        </div>
      </div>
      <span className="author-symbol" aria-hidden="true">σ²</span>
    </div>
  </section>;
}
