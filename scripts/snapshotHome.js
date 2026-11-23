// Runs before every build: saves the homepage's catalog data (the poster wall
// + the per-category rows) into src/data/homeSnapshot.json so the homepage
// can paint real posters on the very first render instead of waiting on the
// API (which can be slow right after the backend wakes up). The page still
// refreshes from the live API right after loading, so this is only ever the
// first frame. If the API can't be reached, the previous snapshot stays.
import { writeFileSync, existsSync, mkdirSync, readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const API = process.env.VITE_API_URL || "https://xposters-backend.vercel.app/api";
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "homeSnapshot.json");

const slim = (p) => ({ id: p.id, name: p.name, category: p.category, image: p.image });

// Same duplicate-upload list the site uses (see src/api/products.js), so the
// snapshot never shows a poster twice either.
let hidden = new Set();
try {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "duplicatePosters.json");
  hidden = new Set(JSON.parse(readFileSync(file, "utf8")).hide);
} catch {
  // no list: nothing hidden
}
const unique = (list) => {
  const seen = new Set();
  return list.filter((p) => {
    if (hidden.has(String(p.id).slice(-12)) || seen.has(p.image)) return false;
    seen.add(p.image);
    return true;
  });
};

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

try {
  const [sections, featured] = await Promise.all([get(`${API}/products/sections?limit=18`), get(`${API}/products/featured`)]);
  const out = {
    sections: Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, unique(v).slice(0, 10).map(slim)])),
    featured: unique(featured).map(slim),
  };
  if (!existsSync(path.dirname(OUT))) mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out));
  console.log("homeSnapshot.json updated");
} catch (err) {
  console.warn("homeSnapshot: keeping previous snapshot (" + err.message + ")");
}
