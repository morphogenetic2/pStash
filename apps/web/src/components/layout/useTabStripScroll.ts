import { useCallback, useEffect, useRef, useState } from "react";

export function useTabStripScroll(activeConstructId: string | null, openTabIds: string[], constructCount: number) {
  const [tabScrollState, setTabScrollState] = useState({ left: false, right: false });
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const syncTabScrollState = useCallback(() => {
    const el = tabListRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setTabScrollState((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  }, []);

  // Track tab strip overflow + translate vertical mouse-wheel scrolling into smooth horizontal scroll
  useEffect(() => {
    const el = tabListRef.current;
    if (!el) return;
    syncTabScrollState();

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
        syncTabScrollState();
      }
    };

    el.addEventListener("scroll", syncTabScrollState, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        syncTabScrollState();
        el.querySelector('[aria-selected="true"]')?.parentElement?.scrollIntoView?.({
          block: "nearest",
          inline: "nearest",
        });
      });
      ro.observe(el);
    }
    window.addEventListener("resize", syncTabScrollState);

    return () => {
      el.removeEventListener("scroll", syncTabScrollState);
      el.removeEventListener("wheel", onWheel);
      ro?.disconnect();
      window.removeEventListener("resize", syncTabScrollState);
    };
  }, [syncTabScrollState, openTabIds.length, constructCount]);

  // Auto-scroll newly active tab into view when switching constructs or assembling a new plasmid
  useEffect(() => {
    if (!activeConstructId) return;
    const idx = openTabIds.indexOf(activeConstructId);
    if (idx < 0) return;
    const btn = tabButtonRefs.current[idx];
    if (btn && typeof btn.scrollIntoView === "function") {
      (btn.parentElement ?? btn).scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }
    const id = window.setTimeout(syncTabScrollState, 180);
    return () => window.clearTimeout(id);
  }, [activeConstructId, openTabIds, syncTabScrollState]);

  const scrollTabsBy = useCallback((direction: -1 | 1) => {
    const el = tabListRef.current;
    if (!el) return;
    const step = Math.max(180, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  }, []);

  return { tabListRef, tabButtonRefs, tabScrollState, scrollTabsBy };
}
