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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\d{10}$/;

// The "Customizable Posters" category has no real product listing - it's an
// upload form instead. Kept inside CategoryPage (rather than a separate
// page/route) since /collections/:slug already routes every category slug
// here, customizable-posters included.
function CustomPosterForm() {
  const [mode, setMode] = useState("upload"); // "upload" | "link"
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  // Tracks whether the current preview <img> has actually finished loading,
  // so it can pick up the .loaded class the shared .poster-frame CSS relies
  // on (that CSS starts every image at opacity: 0 and only reveals it once
  // .loaded is added - PosterImage.jsx does the same thing for product
  // photos). Reset to false whenever the preview source changes, so a new
  // pick/link doesn't render with the previous image's visibility.
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const [imageLink, setImageLink] = useState("");
  const [selectedSize, setSelectedSize] = useState(SIZES[0]);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState({});
  const { addToCart } = useCart();
  const fileInputRef = useRef(null);

  // Enhancement: as soon as there's an image (and again if the size changes)
  // it's sent to the backend, which upscales/cleans it to 300 DPI for that
  // size and hosts the result. The customer sees the enhanced image before
  // submitting, and the order then just references it.
  const [enhanced, setEnhanced] = useState(null);
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceError, setEnhanceError] = useState(null);
  const enhanceRun = useRef(0);

  useEffect(() => {
    const link = cleanLink(imageLink);
    const hasSource = mode === "upload" ? !!file : /^https?:\/\/\S+\.\S+$/i.test(link);
    setEnhanced(null);
    setEnhanceError(null);
    if (!hasSource) {
      setEnhancing(false);
      return;
    }
    const run = ++enhanceRun.current;
    setEnhancing(true);
    const timer = setTimeout(
      async () => {
        const fd = new FormData();
        fd.append("size", selectedSize.slug);
        if (mode === "upload") fd.append("image", await fitForUpload(await shrinkForUpload(file)));
        else fd.append("imageLink", link);
        if (run !== enhanceRun.current) return;
        enhanceCustomImage(fd)
          .then((data) => {
            if (run !== enhanceRun.current) return;
            setEnhanced(data);
            setPreviewLoaded(false);
          })
          .catch((err) => {
            if (run !== enhanceRun.current) return;
            setEnhanceError(
              err.response?.data?.message || "Couldn't enhance that image right now - please try again."
            );
          })
          .finally(() => {
            if (run === enhanceRun.current) setEnhancing(false);
          });
      },
      mode === "link" ? 800 : 0
    );
    return () => clearTimeout(timer);
  }, [mode, file, imageLink, selectedSize]);

  function handleFileChange(e) {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setFile(picked);
    setImageLink("");
    setPreviewLoaded(false);
    setFilePreview(URL.createObjectURL(picked));
  }

  function handleModeChange(next) {
    setMode(next);
    setPreviewLoaded(false);
    if (next === "upload") {
      setImageLink("");
    } else {
      setFile(null);
      setFilePreview(null);
    }
  }

  function validate() {
    const next = {};
    if (mode === "upload" && !file) next.image = "Choose an image to upload.";
    if (mode === "link" && !imageLink.trim()) next.image = "Paste a link to your image or Pinterest pin.";
    if (!next.image && enhancing) next.image = "Hold on - we're still enhancing your image.";
    if (!next.image && !enhanced) next.image = enhanceError || "We couldn't enhance that image - try another.";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  // Adds the already-enhanced poster to the cart (opens the cart drawer), then
  // clears the form so another custom poster can be added. Checkout collects
  // the delivery details, so pack deals and the UPI QR work as for any poster.
  function handleAddToCart(e) {
    e.preventDefault();
    if (!validate()) return;
    const add = (item, size) => flyToCart({ from: e.nativeEvent?.submitter, image: item.image, onArrive: () => addToCart(item, 1, size) });
    add(
      {
        id: enhanced.publicId,
        name: `Custom Poster (${selectedSize.label})`,
        image: enhanced.url,
        category: "customizable-posters",
        custom: {
          imagePublicId: enhanced.publicId,
          width: enhanced.width,
          height: enhanced.height,
          notes: notes.trim().slice(0, 500),
          // Kept only for small images the AI couldn't do right away, so
          // the admin can make a sharper print file later.
          ...(enhanced.sourceUrl ? { sourceImage: enhanced.sourceUrl } : {}),
        },
      },
      selectedSize
    );
    setFile(null);
    setFilePreview(null);
    setImageLink("");
    setEnhanced(null);
    setNotes("");
    setErrors({});
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-14">
      <h1 className="font-display text-4xl sm:text-5xl">Customizable Posters</h1>
      <p className="mt-3 max-w-lg text-white/65">
        Upload your own image or paste a link to one (Pinterest pins work too), pick a size, and we'll print it — same rates as every other poster on XPOSTERS.
      </p>

      <div className="mt-10 grid gap-10 md:grid-cols-[1fr_1.2fr]">
        <div>
          <div className="poster-frame relative flex aspect-[3/4] items-center justify-center overflow-hidden">
            {enhanced ? (
              <img
                src={enhanced.url}
                alt="Your enhanced poster preview"
                className={`h-full w-full object-contain ${previewLoaded ? "loaded" : ""}`}
                onLoad={() => setPreviewLoaded(true)}
              />
            ) : mode === "upload" && filePreview ? (
              <img
                src={filePreview}
                alt="Your poster preview"
                className={`h-full w-full object-contain ${previewLoaded ? "loaded" : ""}`}
                onLoad={() => setPreviewLoaded(true)}
              />
            ) : mode === "link" && isPinterestLink(cleanLink(imageLink)) ? (
              <span className="poster-fallback px-6 text-center">Getting the full-size image from Pinterest…</span>
            ) : mode === "link" && imageLink.trim() ? (
              <img
                src={cleanLink(imageLink)}
                alt="Your poster preview"
                className={`h-full w-full object-contain ${previewLoaded ? "loaded" : ""}`}
                onLoad={() => setPreviewLoaded(true)}
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <span className="poster-fallback">Your poster will appear here</span>
            )}
            {enhancing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-center">
                <span className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--xp-accent)] border-t-transparent" />
                <p className="px-6 text-sm text-[var(--xp-accent-bright)]">
                  {mode === "link" && isPinterestLink(cleanLink(imageLink)) ? "Fetching from Pinterest and enhancing" : "Enhancing"} to print quality for {selectedSize.label}…
                </p>
              </div>
            )}
          </div>
          {enhanced && !enhancing && (
            <p className="mt-3 border border-[var(--xp-accent-dim)] bg-[var(--xp-accent)]/10 px-3 py-2 text-xs text-[var(--xp-accent-bright)]">
              ✓ Print-ready {selectedSize.label} · {enhanced.width}×{enhanced.height}px at {enhanced.dpi} DPI
              {enhanced.upscaled
                ? ` (${enhanced.ai ? "AI-enhanced" : "enhanced"} from ${enhanced.originalWidth}×${enhanced.originalHeight}px)`
                : " (already high quality)"}
            </p>
          )}
          {enhanceError && !enhancing && <p role="alert" className="form-error mt-3">{enhanceError}</p>}
        </div>

        <form onSubmit={handleAddToCart} noValidate className="space-y-6">
          <div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleModeChange("upload")}
                className={`flex-1 border px-4 py-2.5 text-sm transition-colors ${
                  mode === "upload"
                    ? "border-[var(--xp-accent)] bg-[var(--xp-accent)] text-[#0c0b09]"
                    : "border-[var(--xp-border-strong)] hover:border-[var(--xp-accent)]"
                }`}
              >
                Upload a file
              </button>
              <button
                type="button"
                onClick={() => handleModeChange("link")}
                className={`flex-1 border px-4 py-2.5 text-sm transition-colors ${
                  mode === "link"
                    ? "border-[var(--xp-accent)] bg-[var(--xp-accent)] text-[#0c0b09]"
                    : "border-[var(--xp-border-strong)] hover:border-[var(--xp-accent)]"
                }`}
              >
                Paste a link / Pinterest
              </button>
            </div>

            {mode === "upload" ? (
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="mt-3 w-full border border-[var(--xp-border-strong)] bg-transparent px-3 py-2.5 text-sm outline-none file:mr-3 file:border-0 file:bg-[var(--xp-accent)] file:px-3 file:py-1.5 file:text-xs file:text-[#0c0b09]"
              />
            ) : (
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                placeholder="Image link or Pinterest pin (pin.it/…)"
                value={imageLink}
                onChange={(e) => {
                  setPreviewLoaded(false);
                  setImageLink(e.target.value);
                }}
                className="mt-3 w-full border border-[var(--xp-border-strong)] bg-transparent px-3 py-2.5 text-sm outline-none focus:border-[var(--xp-accent)]"
              />
            )}
            {errors.image && <p role="alert" className="form-error">{errors.image}</p>}
            {mode === "link" && (
              <p className="mt-2 text-xs text-white/60">
                <span className="text-[var(--xp-accent-bright)]">Pinterest:</span> open the pin, tap Share → Copy link, and paste it here - we fetch the full-size original, not the small preview.
              </p>
            )}
            <p className="mt-2 text-xs text-white/60">
              Any quality works - even small or blurry images are AI-enhanced to sharp, print-ready quality for the size you pick below.
            </p>
          </div>

          <div>
            <p className="mb-2 text-xs text-white/60">Size</p>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  onClick={() => setSelectedSize(s)}
                  className={`border px-3 py-2 text-xs transition-colors ${
                    selectedSize.slug === s.slug
                      ? "border-[var(--xp-accent)] bg-[var(--xp-accent)] text-[#0c0b09]"
                      : "border-[var(--xp-border-strong)] hover:border-[var(--xp-accent)] hover:text-[var(--xp-accent-bright)]"
                  }`}
                >
                  {s.label} · ₹{s.price}
                </button>
              ))}
            </div>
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

          <div className="flex items-center justify-between border-t border-[var(--xp-border)] pt-5">
            <span className="text-sm text-white/60">
              Total: <span className="text-white">₹{selectedSize.price}</span>
            </span>
            <button
              type="submit"
              disabled={enhancing}
              className="btn-primary px-8 py-3.5 text-sm font-medium"
            >
              {enhancing ? "Enhancing…" : "Add to cart"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
