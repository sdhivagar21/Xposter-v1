import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";

const WishlistContext = createContext(null);
const STORAGE_KEY = "xposters_wishlist";

function loadWishlist() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Shown empty while React takes over the prerendered homepage (built with an
// empty wishlist), then the saved one - same as the cart (CartContext.jsx).
const noSubscribe = () => () => {};
const inBrowser = () => true;
const inPrerender = () => false;
const NONE = [];

export function WishlistProvider({ children }) {
  const [saved, setIds] = useState(loadWishlist);
  const hydrated = useSyncExternalStore(noSubscribe, inBrowser, inPrerender);
  const ids = hydrated ? saved : NONE;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  }, [saved]);

  function toggleWishlist(productId) {
    setIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  }

  function isWishlisted(productId) {
    return ids.includes(productId);
  }

  function removeFromWishlist(productId) {
    setIds((prev) => prev.filter((id) => id !== productId));
  }

  const value = { ids, toggleWishlist, isWishlisted, removeFromWishlist, count: ids.length };

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error("useWishlist must be used within WishlistProvider");
  return ctx;
}
