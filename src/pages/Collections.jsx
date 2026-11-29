import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CATEGORIES, collectionsSeo } from "../data/categories.js";
import { Seo } from "../components/ScrollToTop.jsx";
import { fetchCollectionsSummary } from "../api/products.js";
import PosterImage from "../components/PosterImage.jsx";
import LoadingScreen from "../components/LoadingScreen.jsx";

export default function Collections() {
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    // One cover image + count per category - not every product.
    fetchCollectionsSummary()
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load collections right now.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-5 py-14">
      <Seo {...collectionsSeo()} />
      <h1 className="font-display text-4xl sm:text-5xl">Collections</h1>
      <p className="mt-3 max-w-md text-white/65">Pick a world and start filling your walls — or upload your own.</p>

      {loading && <LoadingScreen />}
      {error && <p role="alert" className="alert-error mt-10">{error}</p>}

      {!loading && !error && (
        <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {CATEGORIES.map((cat) => {
            const isCustom = cat.slug === "customizable-posters";
            const info = summary[cat.slug];
            const count = info?.count || 0;
            return (
              <Link key={cat.slug} to={`/collections/${cat.slug}`} className="group block">
                {info?.cover ? (
                  <PosterImage src={info.cover} alt={cat.name} aspect="aspect-[3/4]" />
                ) : (
                  <div className="poster-frame flex aspect-[3/4] items-center justify-center">
                    <span className="poster-fallback">{isCustom ? "+ Upload" : cat.name}</span>
                  </div>
                )}
                <p className="mt-3 font-display text-lg tracking-wide">{cat.name}</p>
                <p className="text-xs text-white/60">
                  {isCustom ? "Upload your own design" : `${count} ${count === 1 ? "poster" : "posters"}`}
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
