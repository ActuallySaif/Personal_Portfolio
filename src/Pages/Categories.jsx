import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import './Categories.css';
import CategoryOrbit from '../Components/Categories/CategoryOrbit';
import { usePageHold, usePageShown } from '../Components/Layout/PageLoader';
import { fetchAllCategories } from '../data/projects';
import { normalise } from '../data/categories';

// The Figma frame is 1920 x 944; the orbit needs about this much room, so the stage is scaled to fit it.
const FIT = { w: 1840, h: 960 };
const MIN_SCALE = 0.42;
// Below this width the orbit becomes a list.
const LIST_BELOW = 720;
// Fade to black before opening a category (matches .categories-page transition).
const LEAVE_MS = 600;

function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => setSize(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

/** /categories: every project category, in a circle that tips back into a 3D orbit around the title. */
const Categories = () => {
  const navigate = useNavigate();
  const ready = usePageHold();
  const shown = usePageShown();
  const { w, h } = useViewport();
  const [categories, setCategories] = useState(null);
  const [query, setQuery] = useState('');
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAllCategories().then((list) => {
      if (cancelled) return;
      setCategories(list);
      ready();
    });
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const list = w < LIST_BELOW;
  const scale = Math.max(MIN_SCALE, Math.min(w / FIT.w, h / FIT.h));

  // Search by title or tag. null = no search (everything lit).
  const matches = useMemo(() => {
    const q = normalise(query);
    if (!q || !categories) return null;
    return new Set(categories.filter((c) => normalise(`${c.title} ${c.tag}`).includes(q)).map((c) => c.id));
  }, [query, categories]);

  const open = (category) => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(
      () => navigate(`/category/${category.slug}`, { state: { seamless: true, category, from: 'categories' } }),
      LEAVE_MS
    );
  };

  const onSearch = (e) => {
    e.preventDefault();
    const first = categories?.find((c) => matches?.has(c.id));
    if (first) open(first);
  };

  const count = categories?.length ?? 0;
  const heading = (
    <div className="categories-heading">
      <p className="categories-kicker">Selected work / {String(count).padStart(2, '0')} containers</p>
      <h1 className="categories-title">CATEGORIES</h1>
      <p className="categories-sub">{list ? 'Choose a category to explore' : 'Choose a category to explore · ← → to turn'}</p>
    </div>
  );

  return (
    <div className={`categories-page${leaving ? ' is-leaving' : ''}${list ? ' is-list' : ''}`}>
      {list ? (
        categories && (
          <CategoryOrbit categories={categories} started={shown} matches={matches} list onOpen={open}>
            {heading}
          </CategoryOrbit>
        )
      ) : (
        <div className="categories-stage" style={{ '--stage-scale': scale }}>
          {categories && (
            <CategoryOrbit categories={categories} started={shown} matches={matches} frozen={leaving} onOpen={open}>
              {heading}
            </CategoryOrbit>
          )}
        </div>
      )}

      <button
        type="button"
        className="categories-back"
        onClick={() => navigate('/', { state: { scrollTo: 'level-03' } })}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 12H5m6-7-7 7 7 7" />
        </svg>
        Back to home
      </button>

      <form className="categories-search" role="search" onSubmit={onSearch}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="m15 15 5.5 5.5" />
        </svg>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          placeholder="Search"
          aria-label="Search categories"
        />
      </form>
      {matches && (
        <p className="categories-search-note" aria-live="polite">
          {matches.size ? `${matches.size} found · enter to open` : 'No category matches'}
        </p>
      )}
    </div>
  );
};

export default Categories;
