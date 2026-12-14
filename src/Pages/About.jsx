import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import './About.css';
import PointCloudPortrait from '../Components/Portrait/PointCloudPortrait';
import { usePageHold } from '../Components/Layout/PageLoader';
import { fetchProfile } from '../data/profile';
import ContactPanel from '../Components/Contact/ContactPanel';

// Where each label's panel sits relative to its anchor on the model (pixels).
// side: which side of the head the panel goes; dy: vertical offset from the anchor.
const LAYOUT = {
  name: { side: 'right', dy: -90 },
  location: { side: 'right', dy: -10 },
  skills: { side: 'right', dy: 90 },
  age: { side: 'left', dy: -70 },
  bio: { side: 'left', dy: 70 },
  socials: { side: 'right', dy: 60 },
};
const MOBILE = 760; // below this width labels stack under the portrait instead

/**
 * A HUD label pinned to a point on the model: dot on the model, elbowed leader line, text panel.
 * PointCloudPortrait calls setAnchor(x, y) every frame with the anchor's screen position.
 */
const Label = forwardRef(({ id, kicker, children, wide = false }, ref) => {
  const panel = useRef();
  const line = useRef();
  const dot = useRef();
  const { side, dy } = LAYOUT[id];

  useImperativeHandle(ref, () => ({
    setAnchor(x, y) {
      if (!panel.current || window.innerWidth < MOBILE) return;
      const s = side === 'right' ? 1 : -1;
      const reach = Math.min(300, window.innerWidth * 0.2);
      const py = y + dy;
      const px = x + s * reach;
      panel.current.style.transform = `translate(${px}px, ${py}px) translate(${side === 'right' ? '0' : '-100%'}, -50%)`;
      line.current?.setAttribute('points', `${x},${y} ${x + s * reach * 0.35},${py} ${px},${py}`);
      dot.current?.setAttribute('cx', x);
      dot.current?.setAttribute('cy', y);
    },
  }), [side, dy]);

  return (
    <>
      <svg className="about-lines" aria-hidden="true">
        <polyline ref={line} className="about-line" points="" />
        <circle ref={dot} className="about-dot" r="3" cx="-10" cy="-10" />
      </svg>
      <div ref={panel} className={`about-label about-label--${side}${wide ? ' about-label--wide' : ''}`}>
        <p className="about-kicker">{kicker}</p>
        {children}
      </div>
    </>
  );
});

/** One social link: its icon from storage (trying each candidate URL), or a text badge if none load. */
const SocialLink = ({ social }) => {
  const [tried, setTried] = useState(0);
  const src = social.icons[tried];
  return (
    <a className="about-social" href={social.url} target="_blank" rel="noopener noreferrer" aria-label={social.label} title={social.label}>
      {src ? (
        <img src={src} alt="" onError={() => setTried((n) => n + 1)} />
      ) : (
        <span className="about-social__badge" aria-hidden="true">{social.short}</span>
      )}
    </a>
  );
};

/** /about — point-cloud portrait with profile info pinned around it, all from Supabase. */
const About = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // The contact panel is open while the address ends in #contact, so it can be linked to directly
  // (e.g. /about#contact) and the browser back button closes it.
  const contactOpen = location.hash === '#contact';
  const openContact = () => navigate({ hash: 'contact' }, { state: { contactFromPage: true } });
  const closeContact = useCallback(() => {
    if (location.state?.contactFromPage) navigate(-1);
    else navigate({ hash: '' }, { replace: true });
  }, [location.state, navigate]);
  const [profile, setProfile] = useState(null);
  const [modelReady, setModelReady] = useState(false);
  const labels = useRef({});
  const ready = usePageHold();

  useEffect(() => {
    let cancelled = false;
    fetchProfile()
      .catch((e) => {
        console.warn('[profile]', e);
        return {};
      })
      .then((p) => !cancelled && setProfile(p));
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the preloader up until both the model and the profile are in.
  useEffect(() => {
    if (modelReady && profile) ready();
  }, [modelReady, profile, ready]);

  const onModelReady = useCallback(() => setModelReady(true), []);
  const bind = (key) => (el) => (labels.current[key] = el);

  const p = profile ?? {};
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Your Name';

  return (
    <div className={`about-page${contactOpen ? ' is-contact-open' : ''}`}>
      <PointCloudPortrait labelsRef={labels} onReady={onModelReady} />

      <div className="about-labels">
        <Label id="name" kicker="Subject // 01" ref={bind('name')}>
          <h1 className="about-name">{name}</h1>
        </Label>

        <Label id="age" kicker="Age // 02" ref={bind('age')}>
          <p className="about-value">{p.age ?? '--'}</p>
        </Label>

        {p.location && (
          <Label id="location" kicker="Location // 03" ref={bind('location')}>
            <p className="about-value about-value--small">{p.location}</p>
          </Label>
        )}

        <Label id="bio" kicker="Bio // 04" ref={bind('bio')} wide>
          <p className="about-bio">{p.bio || 'Bio coming soon.'}</p>
        </Label>

        <Label id="skills" kicker="Skills // 05" ref={bind('skills')} wide>
          <ul className="about-skills">
            {(p.skills?.length ? p.skills : [{ name: 'Skills coming soon' }]).map((s) => (
              <li key={s.name}>
                {s.icon && <img src={s.icon} alt="" />}
                {s.name}
              </li>
            ))}
          </ul>
        </Label>
        {p.socials?.length > 0 && (
          <Label id="socials" kicker="Socials // 06" ref={bind('socials')}>
            <nav className="about-socials" aria-label="Social links">
              {p.socials.map((s) => (
                <SocialLink key={s.key} social={s} />
              ))}
            </nav>
          </Label>
        )}
      </div>

      <button
        type="button"
        className="category-back about-back"
        onClick={() => navigate('/', { state: { scrollTo: 'level-01' } })}
      >
        ← Back to the bay
      </button>

      <div className="about-footer">
        <p className="about-hint">Move your cursor around</p>
        <button type="button" className="about-contact" onClick={openContact}>
          Get in touch →
        </button>
      </div>

      <ContactPanel open={contactOpen} onClose={closeContact} />
    </div>
  );
};

export default About;
