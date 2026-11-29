import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { getCategoryName, SIZES } from "../data/categories.js";
import { fetchAllProducts, getCachedAll } from "../api/products.js";
import { enhanceCustomImage } from "../api/orders.js";
import { fitForUpload } from "../api/client.js";
import { useCart } from "../context/CartContext.jsx";
import { ProductGrid } from "../components/ProductCard.jsx";
import { flyToCart } from "../components/DealCelebration.jsx";

const SORT_OPTIONS = [
  { id: "shuffle", label: "Shuffle" },
  { id: "newest", label: "Newest" },
  { id: "price-asc", label: "Price: Low to High" },
  { id: "price-desc", label: "Price: High to Low" },
];

// Collections open shuffled. The mix is new for every visit (per browser tab)
// but stays the same while the visitor browses, so going into a poster and
// pressing Back lands on the same spot. Tapping "Shuffle" again reshuffles.
function shuffleSeed(fresh = false) {
  let seed = 0;
  try {
    seed = Number(sessionStorage.getItem("xp_shuffle_seed")) || 0;
  } catch {
    seed = 0;
  }
  if (fresh || !seed) {
    seed = Math.floor(Math.random() * 2147483646) + 1;
    try {
      sessionStorage.setItem("xp_shuffle_seed", String(seed));
    } catch {
      // storage unavailable: the shuffle just won't survive a reload
    }
  }
  return seed;
}

// Stable pseudo-random order: each poster gets a rank from (seed, id).
function shuffled(list, seed) {
  const rank = (id) => {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    return (h ^ (h >>> 15)) >>> 0;
  };
  return list
    .map((p) => [rank(String(p.id)), p])
    .sort((a, b) => a[0] - b[0])
    .map((e) => e[1]);
}

const arrange = (list, sort, seed) => (sort === "shuffle" ? shuffled(list, seed) : list);

export default function CategoryPage() {
  const { slug } = useParams();
  const [sort, setSort] = useState("shuffle");
  const [seed, setSeed] = useState(() => shuffleSeed());
  const apiSort = sort === "shuffle" ? "newest" : sort;
  const categoryName = getCategoryName(slug);
  const isCustomPosters = slug === "customizable-posters";
  const cached = isCustomPosters ? null : getCachedAll({ category: slug, sort: apiSort });
  const [products, setProducts] = useState(cached ? arrange(cached.products, sort, seed) : []);
  const [total, setTotal] = useState(cached ? cached.total : 0);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState(null);

  function pickSort(id) {
    if (id === "shuffle" && sort === "shuffle") setSeed(shuffleSeed(true));
    setSort(id);
  }

  // The whole category is fetched at once (it's small JSON), but ProductGrid
  // only builds the cards a batch at a time. The customizable-posters
  // "category" isn't backed by real Product documents (see CustomPosterForm
  // below), so there's nothing to fetch for it.
  useEffect(() => {
    if (isCustomPosters) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const hit = getCachedAll({ category: slug, sort: apiSort });
    if (hit) {
      setProducts(arrange(hit.products, sort, seed));
      setTotal(hit.total);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    fetchAllProducts({ category: slug, sort: apiSort })
      .then((data) => {
        if (cancelled) return;
        setProducts(arrange(data.products, sort, seed));
        setTotal(data.total);
      })
      .catch(() => {
        if (!cancelled && !hit) setError("Couldn't load this category right now.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, sort, apiSort, seed, isCustomPosters]);

  if (isCustomPosters) {
    return <CustomPosterForm />;
  }

  return (
    <div className="mx-auto max-w-6xl px-5 py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl">{categoryName}</h1>
          <p className="mt-2 text-sm text-white/60">
            {loading ? "Loading..." : `${total} ${total === 1 ? "poster" : "posters"}`}
          </p>
        </div>

        <div className="flex gap-2">
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => pickSort(opt.id)}
              className={`border px-3 py-2 text-xs transition-colors ${
                sort === opt.id
                  ? "border-[var(--xp-accent)] bg-[var(--xp-accent)] text-[#0c0b09]"
                  : "border-[var(--xp-border-strong)] text-white/70 hover:border-[var(--xp-accent)] hover:text-[var(--xp-accent-bright)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="alert-error mt-10">{error}</p>}

      {!error && !loading && products.length === 0 && (
        <div className="mt-16 text-center">
          <p className="text-white/65">No posters in this category yet.</p>
          <Link to="/collections" className="btn-outline mt-4 inline-block px-5 py-2.5 text-sm">
            Browse other collections
          </Link>
        </div>
      )}

      {!error && products.length > 0 && (
        <ProductGrid key={`${slug}|${sort}|${seed}`} listKey={`${slug}|${sort}|${seed}`} products={products} />
      )}
    </div>
  );
}

const MAX_UPLOAD_SIDE = 5200; // the biggest print (A3 @ 300 DPI) is 3510x4950

// Camera/phone originals can be huge. Anything over ~4MB or ~5200px is
// downscaled in the browser first (still more pixels than any print needs),
// so big files upload quickly and never hit a size limit. Falls back to the
// original file if the browser can't decode it.
async function shrinkForUpload(file) {
  try {
    if (!file.type.startsWith("image/")) return file;
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const longSide = Math.max(bitmap.width, bitmap.height);
    if (file.size <= 4 * 1024 * 1024 && longSide <= MAX_UPLOAD_SIDE) {
      bitmap.close();
      return file;
    }
    const scale = Math.min(1, MAX_UPLOAD_SIDE / longSide);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

// What people actually paste: a bare "pin.it/abc", or Pinterest's whole share
// message ("Check this out! https://pin.it/abc"). Returns a clean https link.
function cleanLink(raw) {
  let s = String(raw || "").trim();
  const inText = s.match(/https?:\/\/\S+/i);
  if (inText) s = inText[0];
  else if (/^(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(s)) s = `https://${s}`;
  return s.replace(/[)\].,'"]+$/, "");
}
const isPinterestLink = (link) => /^https?:\/\/(?:[\w-]+\.)*(?:pinterest\.[a-z.]+|pin\.it|pinimg\.com)\//i.test(link);

// The "Customizable Posters" category has no real product listing - it's an
// upload form instead. Kept inside CategoryPage (rather than a separate
// page/route) since /collections/:slug already routes every category slug
// here, customizable-posters included.
//
// Customers can add one image or a whole batch at once: any number of files,
// or links pasted one per line (Pinterest pins too). Every image is sent to
// the backend, which upscales/cleans it to 300 DPI for its print size and
// hosts the result, so the customer sees the print-ready poster before adding
// it. One size applies to the whole batch, and any single poster can be
// switched to another size (which enhances that one again). Images are
// enhanced a couple at a time in the background; if the backend says it's
// busy (429) the queue pauses for a minute and then carries on by itself.
const ENHANCE_AT_ONCE = 2;
const BUSY_PAUSE_MS = 60 * 1000;
let customSeq = 0;

function linksIn(text) {
  const found = [];
  let bad = 0;
  for (const line of String(text || "").split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const urls = trimmed.match(/https?:\/\/\S+/gi);
    const candidates = urls || [cleanLink(trimmed)];
    for (const c of candidates) {
      const link = cleanLink(c);
      if (/^https?:\/\/\S+\.\S+$/i.test(link)) found.push(link);
      else bad++;
    }
  }
  return { links: found, bad };
}

// An <img> that fades in once loaded (the shared .poster-frame CSS starts
// images at opacity 0 and reveals them when .loaded is added).
function FadeImg({ src, alt }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={`h-full w-full object-contain ${loaded ? "loaded" : ""}`}
      onLoad={() => setLoaded(true)}
      onError={(e) => {
        e.currentTarget.style.display = "none";
      }}
    />
  );
}

function CustomPosterForm() {
  const [mode, setMode] = useState("upload"); // "upload" | "link"
  const [items, setItems] = useState([]);
  const [batchSize, setBatchSize] = useState(SIZES[0].slug);
  const [linkText, setLinkText] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState(null);
  const [paused, setPaused] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [wake, setWake] = useState(0);
  const { addManyToCart } = useCart();
  const fileInputRef = useRef(null);
  const inflight = useRef(new Set());
  const pausedUntil = useRef(0);

  const sizeOf = (slug) => SIZES.find((s) => s.slug === slug) || SIZES[0];
  const patch = (id, change) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...(typeof change === "function" ? change(it) : change) } : it)));

  // The enhance queue: whenever the list changes (or a job finishes), start
  // waiting images until ENHANCE_AT_ONCE are running.
  useEffect(() => {
    const wait = pausedUntil.current - Date.now();
    if (wait > 0) {
      const t = setTimeout(() => setWake((w) => w + 1), wait + 50);
      return () => clearTimeout(t);
    }
    for (const it of items) {
      if (inflight.current.size >= ENHANCE_AT_ONCE) break;
      if (it.status === "waiting" && !inflight.current.has(it.id)) enhanceOne(it);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, wake]);

  // Free the local previews when the form goes away.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  });
  useEffect(
    () => () => {
      for (const it of itemsRef.current) if (it.kind === "file" && it.preview) URL.revokeObjectURL(it.preview);
    },
    []
  );

  async function enhanceOne(it) {
    inflight.current.add(it.id);
    const size = it.size;
    patch(it.id, { status: "enhancing", error: null });
    try {
      const fd = new FormData();
      fd.append("size", size);
      if (it.kind === "file") fd.append("image", await fitForUpload(await shrinkForUpload(it.file)));
      else fd.append("imageLink", it.link);
      const data = await enhanceCustomImage(fd);
      // If the size was changed while this was running, do it again.
      patch(it.id, (cur) => (cur.size === size ? { status: "ready", enhanced: data } : { status: "waiting", enhanced: null }));
      setPaused(false);
    } catch (err) {
      if (err.response?.status === 429) {
        pausedUntil.current = Date.now() + BUSY_PAUSE_MS;
        setPaused(true);
        patch(it.id, { status: "waiting" });
      } else {
        patch(it.id, {
          status: "error",
          error: err.response?.data?.message || "Couldn't enhance this one - try again or remove it.",
        });
      }
    } finally {
      inflight.current.delete(it.id);
      setWake((w) => w + 1);
    }
  }

  function newItem(fields) {
    return { id: `cp${++customSeq}`, size: batchSize, sizeLocked: false, status: "waiting", enhanced: null, error: null, ...fields };
  }

  function addFiles(list) {
    const all = Array.from(list || []);
    const files = all.filter((f) => (f.type || "").startsWith("image/"));
    const skipped = all.length - files.length;
    if (files.length) {
      setItems((prev) => [...prev, ...files.map((file) => newItem({ kind: "file", file, name: file.name, preview: URL.createObjectURL(file) }))]);
    }
    setMessage(
      skipped
        ? files.length
          ? `Skipped ${skipped} file${skipped === 1 ? "" : "s"} that ${skipped === 1 ? "isn't an image" : "aren't images"}.`
          : "Those weren't images - choose JPG, PNG or WEBP files."
        : null
    );
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function addLinks() {
    const { links, bad } = linksIn(linkText);
    if (!links.length) {
      setMessage(bad ? "Those don't look like image links - paste one link per line." : "Paste at least one link.");
      return;
    }
    setItems((prev) => [...prev, ...links.map((link) => newItem({ kind: "link", link, name: link, preview: isPinterestLink(link) ? null : link }))]);
    setLinkText("");
    setMessage(bad ? `Added ${links.length}. Skipped ${bad} line${bad === 1 ? "" : "s"} that ${bad === 1 ? "isn't a link" : "aren't links"}.` : null);
  }

  // A new size for the batch re-enhances every poster that hasn't been given
  // its own size.
  function changeBatchSize(slug) {
    setBatchSize(slug);
    setItems((prev) =>
      prev.map((it) =>
        it.sizeLocked || it.size === slug
          ? it
          : { ...it, size: slug, status: it.status === "enhancing" ? "enhancing" : "waiting", enhanced: null, error: null }
      )
    );
  }

  function changeItemSize(id, slug) {
    patch(id, (cur) =>
      cur.size === slug
        ? {}
        : { size: slug, sizeLocked: slug !== batchSize, status: cur.status === "enhancing" ? "enhancing" : "waiting", enhanced: null, error: null }
    );
  }

  function removeItem(id) {
    setItems((prev) => {
      const it = prev.find((i) => i.id === id);
      if (it?.kind === "file" && it.preview) URL.revokeObjectURL(it.preview);
      return prev.filter((i) => i.id !== id);
    });
  }

  function clearAll() {
    for (const it of items) if (it.kind === "file" && it.preview) URL.revokeObjectURL(it.preview);
    setItems([]);
    setMessage(null);
  }

  const ready = items.filter((i) => i.status === "ready");
  const working = items.filter((i) => i.status === "waiting" || i.status === "enhancing").length;
  const failed = items.filter((i) => i.status === "error").length;
  const total = items.reduce((sum, i) => sum + sizeOf(i.size).price, 0);

  // Adds every print-ready poster to the cart in one go (opens the cart
  // drawer); posters still enhancing stay here and can be added after.
  // Checkout collects the delivery details, so pack deals and the UPI QR
  // work as for any poster.
  function handleAddToCart(e) {
    if (!ready.length) {
      setMessage(working ? "Hold on - your posters are still being enhanced." : "Add at least one image first.");
      return;
    }
    const note = notes.trim().slice(0, 500);
    const entries = ready.map((it) => {
      const size = sizeOf(it.size);
      const en = it.enhanced;
      return {
        product: {
          id: en.publicId,
          name: `Custom Poster (${size.label})`,
          image: en.url,
          category: "customizable-posters",
          custom: {
            imagePublicId: en.publicId,
            width: en.width,
            height: en.height,
            notes: note,
            // Kept only for small images the AI couldn't do right away, so
            // the admin can make a sharper print file later.
            ...(en.sourceUrl ? { sourceImage: en.sourceUrl } : {}),
          },
        },
        size,
      };
    });
    const ids = new Set(ready.map((i) => i.id));
    flyToCart({ from: e.currentTarget, image: entries[0].product.image, onArrive: () => addManyToCart(entries) });
    for (const it of ready) if (it.kind === "file" && it.preview) URL.revokeObjectURL(it.preview);
    setItems((prev) => prev.filter((i) => !ids.has(i.id)));
    if (ready.length === items.length) setNotes("");
    setMessage(null);
  }

  const tab = (active) =>
    `flex-1 border px-4 py-2.5 text-sm transition-colors ${
      active ? "border-[var(--xp-accent)] bg-[var(--xp-accent)] text-[#0c0b09]" : "border-[var(--xp-border-strong)] hover:border-[var(--xp-accent)]"
    }`;

  return (
    <div className="mx-auto max-w-5xl px-5 py-14">
      <h1 className="font-display text-4xl sm:text-5xl">Customizable Posters</h1>
      <p className="mt-3 max-w-xl text-white/65">
        Upload one image or a whole batch, or paste links (Pinterest pins work too). Pick a size and we'll print them — same rates as every other poster on XPOSTERS.
      </p>

      <div className="mt-10 grid gap-8 md:grid-cols-[1.2fr_1fr]">
        {/* Add images */}
        <div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode("upload")} className={tab(mode === "upload")}>
              Upload files
            </button>
            <button type="button" onClick={() => setMode("link")} className={tab(mode === "link")}>
              Paste links / Pinterest
            </button>
          </div>

          {mode === "upload" ? (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                addFiles(e.dataTransfer.files);
              }}
              className={`mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 border border-dashed px-4 py-8 text-center text-sm transition-colors ${
                dragOver ? "border-[var(--xp-accent)] bg-[var(--xp-accent)]/10" : "border-[var(--xp-border-strong)] hover:border-[var(--xp-accent)]"
              }`}
            >
              <span className="text-[var(--xp-accent-bright)]">Drop images here or tap to choose</span>
              <span className="text-xs text-white/55">Pick one or as many as you like - JPG, PNG or WEBP</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(e) => addFiles(e.target.files)}
              />
            </label>
          ) : (
            <div className="mt-3">
              <textarea
                rows={4}
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder={"One link per line, e.g.\nhttps://pin.it/abc123\nhttps://example.com/photo.jpg"}
                className="w-full resize-y border border-[var(--xp-border-strong)] bg-transparent px-3 py-2.5 text-sm outline-none focus:border-[var(--xp-accent)]"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-white/60">
                  <span className="text-[var(--xp-accent-bright)]">Pinterest:</span> open the pin → Share → Copy link. We fetch the full-size original.
                </p>
                <button type="button" onClick={addLinks} className="btn-outline px-4 py-2 text-xs">
                  Add links
                </button>
              </div>
            </div>
          )}
          {message && (
            <p role="alert" className="form-error mt-2">
              {message}
            </p>
          )}
          <p className="mt-2 text-xs text-white/60">
            Any quality works - even small or blurry images are AI-enhanced to sharp, print-ready quality for the size you pick.
          </p>
        </div>

        {/* Size for the batch + notes */}
        <div className="space-y-6">
          <div>
            <p className="mb-2 text-xs text-white/60">Size for all posters</p>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  onClick={() => changeBatchSize(s.slug)}
                  className={`border px-3 py-2 text-xs transition-colors ${
                    batchSize === s.slug
                      ? "border-[var(--xp-accent)] bg-[var(--xp-accent)] text-[#0c0b09]"
                      : "border-[var(--xp-border-strong)] hover:border-[var(--xp-accent)] hover:text-[var(--xp-accent-bright)]"
                  }`}
                >
                  {s.label} · ₹{s.price}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-white/50">You can change the size of any single poster below.</p>
          </div>

          <div>
            <label className="mb-1 block text-xs text-white/60" htmlFor="cp-notes">
              Notes (optional)
            </label>
            <textarea
              id="cp-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Cropping, framing, anything else we should know"
              className="w-full resize-none border border-[var(--xp-border-strong)] bg-transparent px-3 py-2.5 text-sm outline-none focus:border-[var(--xp-accent)]"
            />
          </div>
        </div>
      </div>

      {/* The batch */}
      {items.length === 0 ? (
        <div className="poster-frame mt-10 flex aspect-[3/1] items-center justify-center sm:aspect-[5/1]">
          <span className="poster-fallback px-6 text-center">Your posters will appear here</span>
        </div>
      ) : (
        <>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-white/70">
              {items.length} {items.length === 1 ? "poster" : "posters"}
              {working > 0 && <span className="text-[var(--xp-accent-bright)]"> · enhancing {working}…</span>}
              {failed > 0 && <span className="text-amber-300"> · {failed} couldn't be enhanced</span>}
            </p>
            <button type="button" onClick={clearAll} className="text-xs text-white/60 underline-offset-2 hover:text-white hover:underline">
              Remove all
            </button>
          </div>
          {paused && (
            <p className="mt-2 text-xs text-amber-300">Lots of images at once - pausing for a minute so the enhancer can catch up. It carries on by itself.</p>
          )}

          <ul className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((it) => {
              const size = sizeOf(it.size);
              const src = it.enhanced?.url || it.preview;
              return (
                <li key={it.id} className="border border-[var(--xp-border)] p-2">
                  <div className="poster-frame relative flex aspect-[3/4] items-center justify-center overflow-hidden">
                    {src ? (
                      <FadeImg key={src} src={src} alt={it.status === "ready" ? "Your enhanced poster" : "Your image"} />
                    ) : (
                      <span className="poster-fallback px-3 text-center text-xs">Getting the full-size image…</span>
                    )}
                    {(it.status === "waiting" || it.status === "enhancing") && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 px-3 text-center">
                        {it.status === "enhancing" ? (
                          <>
                            <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--xp-accent)] border-t-transparent" />
                            <span className="text-xs text-[var(--xp-accent-bright)]">Enhancing to {size.label}…</span>
                          </>
                        ) : (
                          <span className="text-xs text-white/70">Waiting…</span>
                        )}
                      </div>
                    )}
                    {it.status === "error" && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-3 text-center">
                        <span className="text-xs text-amber-300">{it.error}</span>
                        <button type="button" onClick={() => patch(it.id, { status: "waiting", error: null })} className="btn-outline px-3 py-1.5 text-xs">
                          Try again
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => removeItem(it.id)}
                      aria-label="Remove this poster"
                      className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-sm text-white/85 hover:bg-black hover:text-white"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <select
                      value={it.size}
                      onChange={(e) => changeItemSize(it.id, e.target.value)}
                      aria-label="Size for this poster"
                      className="border border-[var(--xp-border-strong)] bg-transparent px-2 py-1.5 text-xs outline-none focus:border-[var(--xp-accent)]"
                    >
                      {SIZES.map((s) => (
                        <option key={s.slug} value={s.slug} className="bg-[#0c0b09]">
                          {s.label} · ₹{s.price}
                        </option>
                      ))}
                    </select>
                    {it.status === "ready" && <span className="text-xs text-[var(--xp-accent-bright)]">✓ Ready</span>}
                  </div>
                  {it.status === "ready" && (
                    <p className="mt-1 text-[11px] leading-snug text-white/50">
                      {it.enhanced.width}×{it.enhanced.height}px · {it.enhanced.dpi} DPI
                      {it.enhanced.upscaled ? ` · ${it.enhanced.ai ? "AI-enhanced" : "enhanced"}` : " · already sharp"}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--xp-border)] pt-5">
        <span className="text-sm text-white/60">
          Total: <span className="text-white">₹{total}</span>
          {items.length > 1 && <span className="text-white/45"> · pack deals apply in the cart</span>}
        </span>
        <button type="button" onClick={handleAddToCart} disabled={!ready.length} className="btn-primary px-8 py-3.5 text-sm font-medium disabled:opacity-50">
          {ready.length > 1 ? `Add ${ready.length} posters to cart` : "Add to cart"}
          {working > 0 && ready.length > 0 ? ` (${working} still enhancing)` : ""}
        </button>
      </div>
    </div>
  );
}
