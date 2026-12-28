import type { DeveloperActivitySnapshot, PulseProject, WeeklyDeveloperActivity } from "../lib/developer-activity";
import { formatSummaryGeneratedTime } from "../lib/today-content";
import "./developer-activity.css";

const pulse = "https://pulse.lusocryptolabs.com/";

function RankingHeading({ children, weekly }: { children: string; weekly: boolean }) {
  const period = weekly ? "Past 7 days" : "Past 24 hours";
  return (
    <h3>
      {children}
      <span className="nl-day">{period}</span>
      <span className="nl-day-short" title={period}>{weekly ? "7d" : "24h"}</span>
    </h3>
  );
}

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

export function DeveloperActivity({ snapshot, archived = false }: { snapshot: DeveloperActivitySnapshot | WeeklyDeveloperActivity | null; archived?: boolean }) {
  const weekly = snapshot && "week" in snapshot ? snapshot : null;
  const boards = snapshot && ("week" in snapshot ? snapshot.week : snapshot.day);
  const digest = weekly?.source ?? pulse + "digest?p=day&lang=en";
  return (
    <section className="developer-activity" aria-labelledby="developer-activity-heading">
      <h2 className="press-heading" id="developer-activity-heading">Developer Activity</h2>
      {snapshot && boards ? <div className="nl-layout">
        <div className="nl-rankings">
          <section>
            <RankingHeading weekly={!!weekly}>Most active projects</RankingHeading>
            {boards.projects.length ? <ol>
              {boards.projects.map(project => <li key={project.repo}><span><Project project={project} /></span></li>)}
            </ol> : <p className="nl-empty">No projects ranked for this period.</p>}
          </section>
          <section>
            <RankingHeading weekly={!!weekly}>Most active people</RankingHeading>
            {boards.people.length ? <ol>
              {boards.people.map(login => (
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
          <h3>New projects{weekly && <span>14-day list</span>}</h3>
          <ul>
            {snapshot.news.map(project => (
              <li key={project.repo}>
                <Project project={project} />
                {project.description && <p>{project.description}</p>}
              </li>
            ))}
          </ul>
        </section>}
      </div> : <p className="nl-empty">{archived ? "Rankings were unavailable for this edition."
        : "Rankings are temporarily unavailable. Visit CKB Pulse for the latest activity."}</p>}
      <footer>
        {weekly && <time dateTime={weekly.asOf}>As of {formatSummaryGeneratedTime(weekly.asOf)} UTC</time>}
        {snapshot && snapshot.news.length > 0 && (
          <a href={digest + "#:~:text=New%20CKB%20projects"} target="_blank" rel="noopener noreferrer">
            More New Projects <span className="source-arrow" aria-hidden="true" />
          </a>
        )}
        <span>
          Source <a href={digest} target="_blank" rel="noopener noreferrer">
            CKB Pulse <span className="source-arrow" aria-hidden="true" />
          </a>
        </span>
      </footer>
    </section>
  );
}
