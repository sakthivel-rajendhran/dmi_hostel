"use client";

import { useState, useEffect } from "react";

export function useMediaQuery(query) {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia(query);
    const initTimer = setTimeout(() => {
      setMatches(media.matches);
    }, 0);
    const listener = () => setMatches(media.matches);
    media.addEventListener("change", listener);
    return () => {
      clearTimeout(initTimer);
      media.removeEventListener("change", listener);
    };
  }, [query]);

  return matches;
}

export default useMediaQuery;
