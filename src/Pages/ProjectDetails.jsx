import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import './ProjectDetails.css';
import { usePageHold } from '../Components/Layout/PageLoader';
import { fetchProject, fetchProjectNeighbours } from '../data/projects';
import { parseShowcase, showcaseLabel } from '../data/showcase';

/** Splits the description into paragraphs (blank lines), joining the hard line breaks inside one. */
function paragraphs(text) {
  return String(text ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);
}

const isVideo = (url) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);

/** Thumbnail, or hazard stripes when a project has none yet. */
function Cover({ src, alt, className = '' }) {
  return src ? (
    <img className={className} src={src} alt={alt} />
  ) : (
    <div className={`${className} pd-empty`} role="img" aria-label={`${alt} (no thumbnail yet)`}>
      <span>No thumbnail yet</span>
    </div>
  );
}

function Showcase({ showcase, title }) {
  if (!showcase || showcase.kind === 'link') return null;
  if (showcase.kind === 'video') {
    return <video className="pd-embed pd-embed--wide" src={showcase.src} controls playsInline preload="metadata" />;
  }
  const shape = showcase.kind === 'instagram' ? 'tall' : showcase.kind === 'applemusic' ? 'music' : 'wide';
  return (
    <div className={`pd-embed pd-embed--${shape}`}>
      <iframe
        src={showcase.embed}
        title={`${title}: showcase`}
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}

/** /projects/:id — one project: hero, brief, facts, showcase video, case study media, next project. */
const ProjectDetails = () => {
  const { id } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [project, setProject] = useState(undefined); // undefined = loading, null = not found
  const [neighbours, setNeighbours] = useState({ prev: null, next: null });
  const ready = usePageHold();

  useEffect(() => {
    let cancelled = false;
    setProject(undefined);
    Promise.all([fetchProject(id), fetchProjectNeighbours(id).catch(() => ({ prev: null, next: null }))]).then(([p, n]) => {
      if (cancelled) return;
      setProject(p);
      setNeighbours(n);
      ready();
    });
    return () => {
      cancelled = true;
    };
  }, [id, ready]);

  // Back to wherever the visitor came from; straight to the bay if they landed here from a link.
  const back = () => {
    if (state?.from) navigate(`/category/${state.from}`);
    else if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate('/');
  };

  const showcase = useMemo(() => parseShowcase(project?.video), [project?.video]);
  const text = useMemo(() => paragraphs(project?.description), [project?.description]);

  if (project === undefined) return <div className="pd-page" />;

  if (project === null) {
    return (
      <div className="pd-page pd-page--missing">
        <button type="button" className="pd-back" onClick={back}>← Back</button>
        <p className="pd-kicker">Project // not found</p>
        <h1 className="pd-title">No details yet</h1>
        <p className="pd-lead">This project is a placeholder or isn't in the database yet.</p>
      </div>
    );
  }

  const [lead, ...rest] = text;
  const tags = [project.categoryTitle, ...project.tools.map((t) => t.name)].filter(Boolean);
  const media = project.media;
  const feature = media[0] ?? null;
  const gallery = media.slice(1);
  const caseLink = project.visit
    ? { href: project.visit, label: 'Visit site ↗' }
    : showcase
      ? { href: showcase.url, label: `${showcaseLabel(showcase)} ↗` }
      : null;

  const facts = [
    project.year && { label: 'Year', value: project.year },
    project.tools.length > 0 && { label: 'Technology', value: project.tools.map((t) => t.name).join(', ') },
    (project.role || project.categoryTitle) && { label: 'Role', value: project.role || project.categoryTitle },
    caseLink && { label: project.visit ? 'Live site' : 'Showcase', value: caseLink.label, href: caseLink.href },
  ].filter(Boolean);

  return (
    <div className="pd-page">
      <button type="button" className="pd-back" onClick={back}>← Back</button>

      {/* ---- Hero ---- */}
      <header className="pd-hero">
        <Cover className="pd-hero__image" src={project.thumbnail} alt={project.title} />
        <div className="pd-hero__shade" />
        <div className="pd-hero__content">
          <p className="pd-kicker">Project // {String(project.id).padStart(2, '0')}</p>
          <h1 className="pd-title">{project.title}</h1>
          <div className="pd-hero__row">
            {tags.length > 0 && (
              <ul className="pd-tags">
                {tags.map((t) => (
                  <li key={t}>
                    <i aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            )}
            {caseLink && (
              <a className="pd-cta" href={caseLink.href} target="_blank" rel="noopener noreferrer">
                {project.visit ? 'Visit site →' : `${showcaseLabel(showcase)} →`}
              </a>
            )}
          </div>
        </div>
      </header>

      {/* ---- Brief + facts ---- */}
      <section className="pd-brief">
        <div>
          <h2 className="pd-heading">The brief</h2>
          <p className="pd-lead">{lead || 'Description coming soon.'}</p>
        </div>
        {facts.length > 0 && (
          <dl className="pd-facts">
            {facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd>
                  {f.href ? (
                    <a href={f.href} target="_blank" rel="noopener noreferrer">
                      {f.value}
                    </a>
                  ) : (
                    f.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {/* ---- Showcase (YouTube / Instagram / Apple Music / video file) ---- */}
      {showcase && showcase.kind !== 'link' && (
        <section className="pd-showcase">
          <h2 className="pd-heading">Showcase</h2>
          <Showcase showcase={showcase} title={project.title} />
        </section>
      )}

      {/* ---- Case study: first media item beside the rest of the description ---- */}
      {(feature || rest.length > 0) && (
        <section className={`pd-case${feature ? '' : ' pd-case--text'}`}>
          {feature && (
            <figure className="pd-case__media">
              {isVideo(feature) ? <video src={feature} controls playsInline muted loop /> : <img src={feature} alt={`${project.title}: detail`} loading="lazy" />}
            </figure>
          )}
          <div className="pd-case__text">
            <h2 className="pd-heading">In detail</h2>
            {(rest.length ? rest : [lead]).filter(Boolean).map((p, i) => (
              <p key={i} className="pd-body">
                {p}
              </p>
            ))}
          </div>
        </section>
      )}

      {/* ---- More media ---- */}
      {gallery.length > 0 && (
        <section className="pd-gallery">
          <h2 className="pd-heading">Gallery</h2>
          <div className="pd-gallery__grid">
            {gallery.map((url) =>
              isVideo(url) ? (
                <video key={url} src={url} controls playsInline muted loop />
              ) : (
                <img key={url} src={url} alt="" loading="lazy" />
              )
            )}
          </div>
        </section>
      )}

      {/* ---- Next / previous ---- */}
      {neighbours.next && (
        <nav className="pd-next" aria-label="More projects">
          {neighbours.prev && neighbours.prev.id !== neighbours.next.id && (
            <Link className="pd-next__link pd-next__link--prev" to={`/projects/${neighbours.prev.id}`} state={state}>
              <span className="pd-kicker">← Previous project</span>
              <span className="pd-next__title">{neighbours.prev.title}</span>
            </Link>
          )}
          <Link className="pd-next__link pd-next__link--next" to={`/projects/${neighbours.next.id}`} state={state}>
            <Cover className="pd-next__image" src={neighbours.next.thumbnail} alt="" />
            <span className="pd-next__shade" />
            <span className="pd-kicker">Next project →</span>
            <span className="pd-next__title">{neighbours.next.title}</span>
          </Link>
        </nav>
      )}
    </div>
  );
};

export default ProjectDetails;
