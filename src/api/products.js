import apiClient from "./client.js";

// Many posters were uploaded more than once (the same image in the same
// collection - e.g. 341 extra copies in Tamil Movies). Until those copies are
// deleted from the database, every listing hides them, using the list in
// src/data/duplicatePosters.json (last 12 characters of each extra copy's id).
// The list loads as its own tiny chunk *in parallel* with the API call, so it
// never slows a page down and isn't in the main bundle.
let hiddenPromise;
function loadHidden() {
  if (!hiddenPromise) {
    hiddenPromise = import("../data/duplicatePosters.json")
      .then((m) => ({ ids: new Set(m.default.hide), counts: m.default.counts || {} }))
      .catch(() => ({ ids: new Set(), counts: {} }));
  }
  return hiddenPromise;
}

// Drops known duplicate uploads, plus anything repeated within this list
// (same id or same image URL).
function dedupe(list, hidden) {
  const seen = new Set();
  return (list || []).filter((p) => {
    if (!p || hidden.ids.has(String(p.id).slice(-12)) || seen.has(p.id) || (p.image && seen.has(p.image))) return false;
    seen.add(p.id);
    if (p.image) seen.add(p.image);
    return true;
  });
}

// Returns { products, total, page, pageSize, totalPages }
export async function fetchProducts({ category, sort, q, page, limit } = {}) {
  const params = {};
  if (category) params.category = category;
  if (sort) params.sort = sort;
  if (q) params.q = q;
  if (page) params.page = page;
  if (limit) params.limit = limit;
  const [{ data }, hidden] = await Promise.all([apiClient.get("/products", { params }), loadHidden()]);
  const products = dedupe(data.products, hidden);
  return { ...data, products, total: Math.max(0, data.total - (data.products.length - products.length)) };
}

export async function fetchFeaturedProducts() {
  const [{ data }, hidden] = await Promise.all([apiClient.get("/products/featured"), loadHidden()]);
  return dedupe(data, hidden);
}

// --- Shuffled order: a new mix every visit, stable while browsing ---------
// The seed lives in sessionStorage (per browser tab), so going into a poster
// and pressing Back lands on the same posters in the same spot. Collection
// pages and the home rows share it.
// Also kept in memory, so it stays the same within a visit even when storage
// is blocked.
let memorySeed = 0;
export function shuffleSeed(fresh = false) {
  let seed = memorySeed;
  try {
    seed = Number(sessionStorage.getItem("xp_shuffle_seed")) || seed;
  } catch {
    // no storage (blocked, or the build-time prerender): use the memory copy
  }
  if (fresh || !seed) {
    seed = Math.floor(Math.random() * 2147483646) + 1;
    try {
      sessionStorage.setItem("xp_shuffle_seed", String(seed));
    } catch {
      // storage unavailable: the shuffle just won't survive a reload
    }
  }
  memorySeed = seed;
  return seed;
}

// Stable pseudo-random order: each poster gets a rank from (seed, id).
export function shuffled(list, seed) {
  const rank = (id) => {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    return (h ^ (h >>> 15)) >>> 0;
  };
  return (list || [])
    .map((p) => [rank(String(p.id)), p])
    .sort((a, b) => a[0] - b[0])
    .map((e) => e[1]);
}

// Returns { [categorySlug]: [product, ...] } for the homepage collection rows.
// With a `seed`, each row is a random pick from the whole collection (the
// backend shuffles with that seed); without one, the newest. Asks for a few
// extra so each row is still full after duplicates are dropped.
export async function fetchHomeSections(limit = 10, seed) {
  const [{ data }, hidden] = await Promise.all([
    apiClient.get("/products/sections", { params: { limit: limit + 8, ...(seed ? { seed } : {}) } }),
    loadHidden(),
  ]);
  return Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, dedupe(v, hidden).slice(0, limit)]));
}

// Returns { [categorySlug]: { count, cover } } for the /collections tiles.
// Counts leave out the hidden duplicate copies.
export async function fetchCollectionsSummary() {
  const [{ data }, hidden] = await Promise.all([apiClient.get("/products/collections-summary"), loadHidden()]);
  return Object.fromEntries(
    Object.entries(data || {}).map(([k, v]) => [k, v ? { ...v, count: Math.max(0, (v.count || 0) - (hidden.counts[k] || 0)) } : v])
  );
}

export async function fetchProduct(id) {
  const { data } = await apiClient.get(`/products/${id}`);
  return data;
}

export async function fetchRelatedProducts(id, limit = 6) {
  const [{ data }, hidden] = await Promise.all([
    apiClient.get(`/products/${id}/related`, { params: { limit: limit + 6 } }),
    loadHidden(),
  ]);
  return dedupe((data || []).filter((p) => p.id !== id), hidden).slice(0, limit);
}

export async function submitReview(id, { name, rating, comment }) {
  const { data } = await apiClient.post(`/products/${id}/reviews`, { name, rating, comment });
  return data;
}

export function averageRating(product) {
  if (!product?.reviews || product.reviews.length === 0) return 0;
  const sum = product.reviews.reduce((acc, r) => acc + r.rating, 0);
  return sum / product.reviews.length;
}
// Backend caps a request at 60 products, so "everything" = page 1 plus the
// remaining pages fetched in parallel. Results are cached per query so going
// back to a listing shows it instantly (needed to restore scroll position).
const allCache = new Map();
const ALL_PAGE_SIZE = 60;

export function getCachedAll(params) {
  return allCache.get(JSON.stringify(params));
}

export async function fetchAllProducts(params = {}) {
  const key = JSON.stringify(params);
  const first = await fetchProducts({ ...params, page: 1, limit: ALL_PAGE_SIZE });
  let products = first.products;
  if (first.totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: first.totalPages - 1 }, (_, i) =>
        fetchProducts({ ...params, page: i + 2, limit: ALL_PAGE_SIZE })
      )
    );
    products = products.concat(...rest.map((r) => r.products));
  }
  products = dedupe(products, await loadHidden()); // also catches repeats across pages
  const result = { products, total: products.length };
  allCache.set(key, result);
  return result;
}
