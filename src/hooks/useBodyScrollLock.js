"use client";

import { useEffect, useRef } from "react";

/**
 * Locks background document scrolling while a mobile drawer/modal is open,
 * preserving and restoring the exact scroll position without layout shift.
 * Allows scrolling inside `allowedScrollRef` while blocking touch pass-through.
 */
export function useBodyScrollLock(isLocked, allowedScrollRef, onEscape) {
  const onEscapeRef = useRef(onEscape);

  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!isLocked || typeof window === "undefined") return;

    const scrollY = window.scrollY || window.pageYOffset || 0;
    const html = document.documentElement;
    const body = document.body;

    const prevStyles = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
    };

    const scrollbarWidth = window.innerWidth - html.clientWidth;
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }

    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";

    const handleTouchMove = (e) => {
      const container = allowedScrollRef?.current;
      if (
        container &&
        e.target instanceof Node &&
        container.contains(e.target) &&
        container.scrollHeight > container.clientHeight
      ) {
        return;
      }
      if (e.cancelable) {
        e.preventDefault();
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onEscapeRef.current?.();
      }
    };

    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("keydown", handleKeyDown);

      html.style.overflow = prevStyles.htmlOverflow;
      html.style.overscrollBehavior = prevStyles.htmlOverscroll;
      body.style.overflow = prevStyles.bodyOverflow;
      body.style.position = prevStyles.bodyPosition;
      body.style.top = prevStyles.bodyTop;
      body.style.left = prevStyles.bodyLeft;
      body.style.right = prevStyles.bodyRight;
      body.style.width = prevStyles.bodyWidth;
      body.style.paddingRight = prevStyles.bodyPaddingRight;

      window.scrollTo(0, scrollY);
    };
  }, [isLocked, allowedScrollRef]);
}

export default useBodyScrollLock;
