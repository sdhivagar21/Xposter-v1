import { useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, OG_IMAGE, absoluteUrl } from "../data/categories.js";

// Remembers each history entry's scroll position. New navigations start at the
// top; going Back (POP) returns to where the user was, waiting for the page
// content (e.g. a long poster grid) to be tall enough before scrolling.
const positions = new Map();

export default function ScrollToTop() {
  const { pathname, search, key } = useLocation();
  const navType = useNavigationType();

  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  }, []);

  // Cleanup runs before the next page scrolls, so it captures the position the
  // user left this entry at.
  useLayoutEffect(() => () => positions.set(key, window.scrollY), [key]);

  useLayoutEffect(() => {
    const target = navType === "POP" ? positions.get(key) : undefined;
    if (!target) {
      window.scrollTo(0, 0);
      return;
    }
    let tries = 0;
    let timer;
    const attempt = () => {
      window.scrollTo(0, target);
      tries += 1;
      if (Math.abs(window.scrollY - target) > 2 && tries < 40) timer = setTimeout(attempt, 100);
    };
    attempt();
    return () => clearTimeout(timer);
  }, [pathname, search, key, navType]);

  return null;
}

// --- Page title and search / link-preview tags ------------------------------
// index.html carries the homepage's tags. Every page calls useSeo with its own
// (built in data/categories.js) and this keeps <head> in step as people move
// around the site. Collection and poster pages also get the same tags baked
// into their HTML at build time (scripts/prerender.js), for crawlers and link
// previews that don't run JavaScript.
// Render <Seo {...productSeo(product)} /> (or any title/description/path/
// image/noindex/jsonLd) once the page has its data; leave it out while the
// page is still loading so the tags stay as they are.
function setTag(selector, make, attr, value) {
  let el = document.head.querySelector(selector);
  if (value == null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = make();
    document.head.appendChild(el);
  }
  if (el.getAttribute(attr) !== value) el.setAttribute(attr, value);
}
const metaTag = (key, name) => () => {
  const el = document.createElement("meta");
  el.setAttribute(key, name);
  return el;
};
const canonicalTag = () => {
  const el = document.createElement("link");
  el.rel = "canonical";
  return el;
};

export function Seo({ title = DEFAULT_TITLE, description = DEFAULT_DESCRIPTION, path, image = OG_IMAGE, type = "website", noindex = false, jsonLd }) {
  const ld = jsonLd ? JSON.stringify(jsonLd) : "";

  useEffect(() => {
    document.title = title;
    const url = path && !noindex ? absoluteUrl(path) : null;
    const defaultImage = image === OG_IMAGE;
    setTag('meta[name="description"]', metaTag("name", "description"), "content", description);
    setTag('meta[name="robots"]', metaTag("name", "robots"), "content", noindex ? "noindex, follow" : "index, follow, max-image-preview:large");
    setTag('link[rel="canonical"]', canonicalTag, "href", url);
    const og = {
      "og:type": type,
      "og:title": title,
      "og:description": description,
      "og:url": url || absoluteUrl(window.location.pathname),
      "og:image": image,
      "og:image:width": defaultImage ? "1200" : null,
      "og:image:height": defaultImage ? "630" : null,
    };
    for (const [key, value] of Object.entries(og)) setTag(`meta[property="${key}"]`, metaTag("property", key), "content", value);
    const twitter = { "twitter:title": title, "twitter:description": description, "twitter:image": image };
    for (const [key, value] of Object.entries(twitter)) setTag(`meta[name="${key}"]`, metaTag("name", key), "content", value);

    let script = document.getElementById("seo-ld");
    if (!ld) {
      script?.remove();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.type = "application/ld+json";
        script.id = "seo-ld";
        document.head.appendChild(script);
      }
      if (script.textContent !== ld) script.textContent = ld;
    }
  }, [title, description, path, image, type, noindex, ld]);

  return null;
}
