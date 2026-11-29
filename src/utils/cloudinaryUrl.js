// Cloudinary lets you resize/compress/re-encode an image that's already
// uploaded just by editing its URL - no re-upload needed. This inserts a
// transformation segment right after "/upload/" so every image is served at
// roughly the size it's actually shown at, in a modern format (WebP/AVIF
// where the browser supports it) instead of the full original upload.
//
// f_auto - best format for the visitor's browser
// q_28 - a fixed, aggressive compression level. Cloudinary's automatic
//        presets stop at "q_auto:low"; this goes past that on purpose,
//        prioritizing load speed over pixel-perfect sharpness - fine for
//        thumbnail/card-sized posters, softer on a full-screen zoom.
// w_<width> - resize to the width actually needed on screen
//
// Safe no-op for anything that isn't a Cloudinary "/upload/" URL - a local
// blob: preview, a missing image, etc. all pass through unchanged.
// A few split posters were uploaded lying on their side. Cloudinary can turn
// an image just by adding "a_<degrees>" to its URL, so these are served
// upright everywhere (cards, cart, orders) without re-uploading anything.
// Keyed by the image's public id (the file name at the end of the URL); a
// re-uploaded image gets a new id, so a fixed upload simply stops matching.
const SIDEWAYS = {
  hayro1f2d3lo87olruhu: -90, // Night Rider
  g7wbolgi0nattlyifcpq: -90, // Cars 9
  h9bqxt2pfmim26cgfzva: -90, // Cars 8
  pajy5tcro7tn7ntlg7sm: -90, // Cars 7
  c8epnfa1xzsshn8xhaol: -90, // Cars 6
  e4umamzjgojvguvtlg7m: -90, // Cars 4
  ncjcwrc00nj8pliq0vi3: 90, // Cars 3 (turned the other way)
  qgbxobe6unn1suixrllk: -90, // Cars 2
  npsio5th4yownzceajsc: -90, // Cars 1
};
const MARKER = "/upload/";
const ROTATED = /^a_-?\d+\//;

// The same URL, turned upright if it's one of the sideways uploads.
export function uprightImage(url) {
  if (!url || typeof url !== "string") return url;
  const index = url.indexOf(MARKER);
  if (index === -1) return url;
  const insertAt = index + MARKER.length;
  if (ROTATED.test(url.slice(insertAt))) return url;
  const id = url.slice(url.lastIndexOf("/") + 1).replace(/\.[a-z0-9]+$/i, "");
  const angle = SIDEWAYS[id];
  return angle ? `${url.slice(0, insertAt)}a_${angle}/${url.slice(insertAt)}` : url;
}

export function optimizedImage(url, width) {
  if (!url || typeof url !== "string") return url;
  const upright = uprightImage(url);
  const index = upright.indexOf(MARKER);
  if (index === -1) return upright;

  // Any rotation stays first, so the width applies to the upright picture.
  let insertAt = index + MARKER.length;
  const turn = upright.slice(insertAt).match(ROTATED);
  if (turn) insertAt += turn[0].length;
  const transform = `f_auto,q_28,w_${width}/`;
  return upright.slice(0, insertAt) + transform + upright.slice(insertAt);
}
