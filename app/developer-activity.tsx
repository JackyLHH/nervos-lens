"use client";

import { useState } from "react";
import type { DeveloperActivitySnapshot, PulseProject } from "../lib/developer-activity";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import "./developer-activity.css";

const pulse = "https://pulse.lusocryptolabs.com/";
const periods = { day: "Past 24 hours", week: "Past 7 days" } as const;

function Project({ project }: { project: PulseProject }) {
  const { repo, organisation } = project;
  const [owner, name] = repo.split("/");
  return (
    <>
      <a href={pulse + "?repo=" + encodeURIComponent(repo) + "&lang=en"} target="_blank" rel="noopener noreferrer">{name}</a>
      <small>{organisation ?? (
        <a className="nl-owner" href={"https://github.com/" + owner} aria-label={`@${owner} on GitHub`}
          target="_blank" rel="noopener noreferrer">@{owner}</a>
      )}</small>
    </>
  );
}

export function DeveloperActivity({ snapshot }: { snapshot: DeveloperActivitySnapshot | null }) {
  const [period, setPeriod] = useState<keyof typeof periods>("day");
  const ranking = snapshot?.[period];
  return (
    <section className="developer-activity" aria-labelledby="developer-activity-heading">
      <h2 className="press-heading" id="developer-activity-heading">Developer Activity</h2>
      {snapshot && ranking ? <>
        <div className="nl-filter">
          <div role="group" aria-label="Activity period">
            {(["day", "week"] as const).map(id => (
              <button key={id} type="button" aria-pressed={period === id}
                onClick={() => setPeriod(id)}>{periods[id]}</button>
            ))}
          </div>
        </div>
        <div className="nl-rankings" aria-live="polite" aria-atomic="true">
          <section>
            <h3>Most active projects</h3>
            {ranking.projects.length ? <ol>
              {ranking.projects.map(project => <li key={project.repo}><span><Project project={project} /></span></li>)}
            </ol> : <p className="nl-empty">No projects ranked for this period.</p>}
          </section>
          <section>
            <h3>Most active people</h3>
            {ranking.people.length ? <ol>
              {ranking.people.map(login => (
                <li key={login}><span>
                  <a href={pulse + "?person=" + encodeURIComponent(login) + "&lang=en"} target="_blank" rel="noopener noreferrer">
                    <span className="nl-at">@</span>{login}
                  </a>
                </span></li>
              ))}
            </ol> : <p className="nl-empty">No people ranked for this period.</p>}
          </section>
        </div>
        {snapshot.news.length > 0 && <section className="nl-new">
          <h3>New CKB projects <span>Past 14 days</span></h3>
          <ul>
            {snapshot.news.map(project => (
              <li key={project.repo}>
                <Project project={project} />
                {project.description && <p>{project.description}</p>}
              </li>
            ))}
          </ul>
        </section>}
      </> : <p className="nl-empty">Rankings are temporarily unavailable. Visit CKB Pulse for the latest activity.</p>}
      <footer>
        <span>Source <a href={pulse + "digest?p=" + period + "&lang=en"} target="_blank" rel="noopener noreferrer">
          CKB Pulse <span aria-hidden="true">↗</span>
        </a></span>
        {snapshot && <time dateTime={snapshot.asOf}>
          {formatBriefingDate(snapshot.asOf.slice(0, 10))} · {snapshot.asOf.slice(11, 16)} UTC
        </time>}
      </footer>
    </section>
  );
}
