// Runs after `vite build` + the SSR build:
// 1. renders the homepage to HTML and writes it into dist/index.html inside
//    <div id="root">;
// 2. writes dist/sitemap.xml and, for /collections, every collection and every
//    poster, its own HTML file (dist/collections.html,
//    dist/collections/<slug>.html, dist/product/<id>.html): the normal app
//    page with that page's title, description, preview image, canonical link
//    and structured data already in <head>, so Google and WhatsApp/Instagram
//    link previews get the right details without running JavaScript. The page
//    body is still drawn in the browser. vercel.json's "cleanUrls" serves
//    /product/<id> from product/<id>.html; anything without a file (a poster
//    added after this build, /search, ...) still gets index.html.
// The poster list comes from node_modules/.cache/xposters/catalog.json, saved
// by scripts/snapshotHome.js just before the build. If anything fails the
// build still succeeds: the normal index.html, and the committed
// public/sitemap.xml.
import { readFileSync, writeFileSync, rmSync, mkdirSync } from "fs";
import { fileURLToPath, pathToFileURL } from "url";
import path from "path";
import { CATEGORIES, OG_IMAGE, absoluteUrl, categorySeo, collectionsSeo, productSeo, shareImage } from "../src/data/categories.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const indexPath = path.join(dist, "index.html");
const ssrDir = path.join(root, "dist-ssr");
const catalogPath = path.join(root, "node_modules", ".cache", "xposters", "catalog.json");

// The built page before the homepage markup goes in: every other page starts
// from this (their body is drawn by the app, not prerendered).
const template = readFileSync(indexPath, "utf8");

try {
  const { render } = await import(pathToFileURL(path.join(ssrDir, "entry-server.js")).href);
  const markup = render();
  if (!template.includes('<div id="root"></div>')) throw new Error("root placeholder not found");
  writeFileSync(indexPath, template.replace('<div id="root"></div>', `<div id="root">${markup}</div>`));
  console.log(`prerendered homepage (${markup.length} bytes)`);
} catch (err) {
  console.warn("prerender skipped:", err.message);
} finally {
  rmSync(ssrDir, { recursive: true, force: true });
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Swaps the homepage's tags in index.html for this page's.
function pageHtml(seo) {
  let html = template;
  const swap = (pattern, tag) => {
    if (!pattern.test(html)) throw new Error(`index.html is missing ${pattern}`);
    html = html.replace(pattern, tag);
  };
  const meta = (attr, key, value) => swap(new RegExp(`<meta ${attr}="${key}" content="[^"]*" />`), `<meta ${attr}="${key}" content="${esc(value)}" />`);
  const url = absoluteUrl(seo.path);
  const image = seo.image || OG_IMAGE;

  swap(/<title>[^<]*<\/title>/, `<title>${esc(seo.title)}</title>`);
  meta("name", "description", seo.description);
  swap(/<link rel="canonical" href="[^"]*" \/>/, seo.noindex ? "" : `<link rel="canonical" href="${esc(url)}" />`);
  meta("name", "robots", seo.noindex ? "noindex, follow" : "index, follow, max-image-preview:large");
  meta("property", "og:type", seo.type || "website");
  meta("property", "og:title", seo.title);
  meta("property", "og:description", seo.description);
  meta("property", "og:url", url);
  meta("property", "og:image", image);
  if (image !== OG_IMAGE) {
    swap(/\s*<meta property="og:image:width" content="[^"]*" \/>/, "");
    swap(/\s*<meta property="og:image:height" content="[^"]*" \/>/, "");
  }
  meta("name", "twitter:title", seo.title);
  meta("name", "twitter:description", seo.description);
  meta("name", "twitter:image", image);
  if (seo.jsonLd) {
    // "<" escaped so a poster name can never close the script tag.
    const ld = JSON.stringify(seo.jsonLd).replace(/</g, "\\u003c");
    html = html.replace("</head>", `  <script type="application/ld+json" id="seo-ld">${ld}</script>\n  </head>`);
  }
  return html;
}

function write(file, html) {
  const target = path.join(dist, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, html);
}

try {
  const { products } = JSON.parse(readFileSync(catalogPath, "utf8"));
  if (!products?.length) throw new Error("catalog is empty");

  const urls = [{ loc: absoluteUrl("/") }, { loc: absoluteUrl("/collections") }];
  write("collections.html", pageHtml(collectionsSeo()));

  for (const { slug } of CATEGORIES) {
    const inCategory = products.filter((p) => p.category === slug);
    // Customizable posters is an upload form, not a list - it's never empty.
    const empty = slug !== "customizable-posters" && inCategory.length === 0;
    write(`collections/${slug}.html`, pageHtml({ ...categorySeo(slug, inCategory), noindex: empty }));
    if (!empty) urls.push({ loc: absoluteUrl(`/collections/${slug}`) });
  }

  for (const product of products) {
    if (!/^[a-f0-9]{24}$/i.test(String(product.id))) continue;
    write(`product/${product.id}.html`, pageHtml(productSeo(product)));
    urls.push({ loc: absoluteUrl(`/product/${product.id}`), image: product.image ? shareImage(product.image) : null });
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls.map((u) =>
      u.image
        ? `  <url><loc>${esc(u.loc)}</loc><image:image><image:loc>${esc(u.image)}</image:loc></image:image></url>`
        : `  <url><loc>${esc(u.loc)}</loc></url>`
    ),
    "</urlset>",
    "",
  ].join("\n");
  writeFileSync(path.join(dist, "sitemap.xml"), xml);
  console.log(`sitemap.xml + page files written (${urls.length} pages, ${products.length} posters)`);
} catch (err) {
  console.warn("poster pages skipped, using the committed sitemap.xml:", err.message);
}
