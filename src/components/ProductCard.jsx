import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import PosterImage from "./PosterImage.jsx";
import { SIZES } from "../data/categories.js";

export default function ProductCard({ product, className = "" }) {
  return (
    <Link
      to={`/product/${product.id}`}
      className={`group block w-40 shrink-0 sm:w-48 ${className}`}
    >
      <PosterImage src={product.image} alt={product.name} width={380} widths={[240, 320, 380]} sizes="(min-width: 640px) 192px, 160px" />
      <div className="mt-3 space-y-0.5">
        <p className="truncate text-sm font-medium text-[var(--xp-white)]">{product.name}</p>
        <p className="text-sm text-[var(--xp-accent)]/80">From ₹{SIZES[0].price}</p>
        <p className="inline-block bg-[var(--xp-accent)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0c0b09]">
          Buy 2 Get 1 Free
        </p>
      </div>
    </Link>
  );
}

// A full poster grid (collection pages, search results) that stays smooth on
// phones however long the list is:
// - only the first STEP cards are put on the page; the next batch is added
//   just before the visitor scrolls to the end, so a 500-poster collection
//   doesn't build 500 cards (and 5,000 elements) up front;
// - each card uses `content-visibility: auto` (.cv-card), so the browser
//   skips layout/paint for cards that are off-screen;
// - how many cards were showing is remembered per list, so pressing Back
//   rebuilds enough of the grid for ScrollToTop to restore the position.
// Give it a `key` that changes with the list (category + sort, search query)
// so a new list starts again from the first batch.
const STEP = 24;
const shownByList = new Map();

export function ProductGrid({ products, listKey }) {
  const [shown, setShown] = useState(() => Math.max(STEP, shownByList.get(listKey) || 0));
  const sentinel = useRef(null);
  const total = products.length;

  useEffect(() => {
    shownByList.set(listKey, shown);
  }, [listKey, shown]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || shown >= total || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShown((n) => Math.min(n + STEP, total));
      },
      { rootMargin: "1600px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, total]);

  return (
    <>
      <div className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">
        {products.slice(0, shown).map((product) => (
          <ProductCard key={product.id} product={product} className="cv-card w-full" />
        ))}
      </div>
      {shown < total && <div ref={sentinel} className="h-px" aria-hidden="true" />}
    </>
  );
}
