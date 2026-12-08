import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import './Category.css';
import CategoryVoid from '../Components/Void/CategoryVoid';
import { usePageHold } from '../Components/Layout/PageLoader';
import { categoryBySlug } from '../data/categories';
import { fetchCategoryBySlug, fetchCategoryProjects } from '../data/projects';

/**
 * /category/:slug — the void behind a container: its wireframe with that category's projects orbiting it.
 * The three containers in the bay have fixed slugs; the other categories (from /categories) use their
 * title as the slug and borrow a container's wireframe.
 */
const Category = () => {
  const { slug } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const passed = state?.category?.slug === slug ? state.category : null;
  const known = passed ?? categoryBySlug(slug) ?? null;
  const [looked, setLooked] = useState({ slug: null, category: null });
  const category = known ?? (looked.slug === slug ? looked.category : null);
  const [projects, setProjects] = useState([]);
  const [hovered, setHovered] = useState(null);
  // Opened from a link instead of the container: keep the preloader up until the wireframe is ready.
  const ready = usePageHold();

  // A category without a container, opened from a link or a refresh: look it up by its slug.
  useEffect(() => {
    if (known) return;
    let cancelled = false;
    fetchCategoryBySlug(slug).then((found) => {
      if (!cancelled) setLooked({ slug, category: found });
    });
    return () => {
      cancelled = true;
    };
  }, [known, slug]);

  useEffect(() => {
    if (!category) return;
    let cancelled = false;
    setProjects([]);
    fetchCategoryProjects(category).then((list) => {
      if (!cancelled) setProjects(list);
    });
    return () => {
      cancelled = true;
    };
  }, [category]);

  if (!category) {
    if (!known && looked.slug === slug) return <Navigate to="/categories" replace />;
    return <div className="category-page" />;
  }

  return (
    <div className="category-page">
      <CategoryVoid
        category={category}
        projects={projects}
        onReady={ready}
        onHover={setHovered}
        onOpen={(project) => navigate(`/projects/${project.id}`, { state: { from: slug } })}
      />

      <button
        type="button"
        className="category-back"
        onClick={() => navigate('/', { state: { scrollTo: 'level-03' } })}
      >
        ← Back to the bay
      </button>

      <button type="button" className="category-all" onClick={() => navigate('/categories', { state: { from: slug } })}>
        All categories →
      </button>

      <div className="category-info">
        <p className="category-kicker">Category // {String(projects.length).padStart(2, '0')} projects</p>
        <h1 className="category-title">{category.label}</h1>
        <p className={`category-hint${hovered ? ' is-project' : ''}`}>
          {hovered ? `Open ${hovered.title}` : 'Drag to look around · click a project to open it'}
        </p>
      </div>
    </div>
  );
};

export default Category;
