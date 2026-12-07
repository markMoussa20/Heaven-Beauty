"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Width of an element, kept up to date with a ResizeObserver. Decorations use it
 * to draw their SVG at the real width (so bulbs, bumps and trees never stretch).
 * Returns 0 until mounted; callers render nothing until then.
 */
export function useMeasuredWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
