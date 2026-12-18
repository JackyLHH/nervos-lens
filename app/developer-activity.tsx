import type { DeveloperActivitySnapshot, PulseProject } from "../lib/developer-activity";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import "./developer-activity.css";

const pulse = "https://pulse.lusocryptolabs.com/";
const digest = pulse + "digest?p=day&lang=en";

function RankingHeading({ children }: { children: string }) {
  return (
    <h3>
      {children}
      <span className="nl-day">Past 24 hours</span>
      <span className="nl-day-short" title="Past 24 hours">24h</span>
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

export function DeveloperActivity({ snapshot }: { snapshot: DeveloperActivitySnapshot | null }) {
  return (
    <section className="developer-activity" aria-labelledby="developer-activity-heading">
      <h2 className="press-heading" id="developer-activity-heading">Developer Activity</h2>
      {snapshot ? <div className="nl-layout">
        <div className="nl-rankings">
          <section>
            <RankingHeading>Most active projects</RankingHeading>
            {snapshot.day.projects.length ? <ol>
              {snapshot.day.projects.map(project => <li key={project.repo}><span><Project project={project} /></span></li>)}
            </ol> : <p className="nl-empty">No projects ranked for this period.</p>}
          </section>
          <section>
            <RankingHeading>Most active people</RankingHeading>
            {snapshot.day.people.length ? <ol>
              {snapshot.day.people.map(login => (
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
          <h3>
            New projects
            <a href={digest + "#:~:text=New%20CKB%20projects"} target="_blank" rel="noopener noreferrer">
              More New Projects <span aria-hidden="true">↗</span>
            </a>
          </h3>
          <ul>
            {snapshot.news.map(project => (
              <li key={project.repo}>
                <Project project={project} />
                {project.description && <p>{project.description}</p>}
              </li>
            ))}
          </ul>
        </section>}
      </div> : <p className="nl-empty">Rankings are temporarily unavailable. Visit CKB Pulse for the latest activity.</p>}
      <footer>
        <span>Source <a href={digest} target="_blank" rel="noopener noreferrer">
          CKB Pulse <span aria-hidden="true">↗</span>
        </a></span>
        {snapshot && <time dateTime={snapshot.asOf}>
          {formatBriefingDate(snapshot.asOf.slice(0, 10))} · {snapshot.asOf.slice(11, 16)} UTC
        </time>}
      </footer>
    </section>
  );
}
