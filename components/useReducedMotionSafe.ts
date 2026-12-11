"use client";

import { useSyncExternalStore } from "react";

// prefers-reduced-motion, without breaking hydration.
//
// framer-motion's useReducedMotion() already knows the real preference on the very first client
// render, but the server can't (it renders as "no preference"). Every `reduce ? … : …` in the
// pages then disagrees with the server HTML: where the markup differs React throws a hydration
// error (#418) and re-renders the page from scratch, and where only attributes differ it keeps
// the server's `style="opacity:0"` from `initial` — so reduced-motion visitors got blank lists
// on /guardians, /stats, /compare and the profile.
//
// useSyncExternalStore answers "no preference" while hydrating (matching the server) and the
// real value right after; components mounted later (client navigation) get the real value
// immediately. Pages key their root on the result so the flip remounts the tree cleanly instead
// of yanking `initial`/`animate` out from under elements that are mid-fade.
const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function useReducedMotionSafe(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
