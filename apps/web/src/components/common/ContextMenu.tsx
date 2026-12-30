import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  children?: ContextMenuItem[];
  onSelect?: () => void;
}

export interface ContextMenuProps {
  isOpen: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  isDark?: boolean;
  ariaLabel?: string;
  onClose: () => void;
}

/**
 * Lightweight viewport-clamped keyboard-accessible context menu (`role="menu"`)
 * with hover/click/keyboard submenu support (`item.children`).
 */
export const ContextMenu: React.FC<ContextMenuProps> = ({
  isOpen,
  x,
  y,
  items,
  isDark = true,
  ariaLabel = "Context actions",
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeIdx, setActiveIdx] = useState(0);
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [submenuFlipLeft, setSubmenuFlipLeft] = useState(false);

  const enabledIndices = items
    .map((item, idx) => (!item.disabled ? idx : -1))
    .filter((i) => i >= 0);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const el = menuRef.current;
    const w = el?.offsetWidth ?? 210;
    const h = el?.offsetHeight ?? Math.min(340, items.length * 32 + 12);
    const winW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const winH = typeof window !== "undefined" ? window.innerHeight : 800;
    const clampedLeft = Math.max(8, Math.min(x, winW - w - 8));
    const clampedTop = Math.max(8, Math.min(y, winH - h - 8));
    setPos({ left: clampedLeft, top: clampedTop });
    setSubmenuFlipLeft(clampedLeft + w + 220 > winW);
    setActiveIdx(enabledIndices[0] ?? 0);
    setOpenSubmenuId(null);
  }, [isOpen, x, y, items.length]);

  useEffect(() => {
    if (!isOpen) return;
    const menuEl = menuRef.current;
    menuEl?.focus({ preventScroll: true });

    const onPointerDown = (e: MouseEvent) => {
      if (menuEl && !menuEl.contains(e.target as Node)) {
        onClose();
      }
    };
    const onScroll = () => onClose();
    const onResize = () => onClose();

    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [isOpen, onClose]);

  if (!isOpen || items.length === 0) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (openSubmenuId) {
        setOpenSubmenuId(null);
      } else {
        onClose();
      }
      return;
    }
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(activeIdx);
    const activeItem = items[activeIdx];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = enabledIndices[(currentPos + 1) % enabledIndices.length];
      setActiveIdx(next);
      setOpenSubmenuId(null);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev =
        enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length];
      setActiveIdx(prev);
      setOpenSubmenuId(null);
    } else if (e.key === "ArrowRight") {
      if (activeItem && !activeItem.disabled && activeItem.children?.length) {
        e.preventDefault();
        setOpenSubmenuId(activeItem.id);
      }
    } else if (e.key === "ArrowLeft") {
      if (openSubmenuId) {
        e.preventDefault();
        setOpenSubmenuId(null);
      }
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIdx(enabledIndices[0]);
      setOpenSubmenuId(null);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIdx(enabledIndices[enabledIndices.length - 1]);
      setOpenSubmenuId(null);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (activeItem && !activeItem.disabled) {
        if (activeItem.children?.length) {
          setOpenSubmenuId(activeItem.id);
        } else {
          onClose();
          activeItem.onSelect?.();
        }
      }
    }
  };

  const renderItemClass = (item: ContextMenuItem, highlighted: boolean) =>
    `w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      item.danger
        ? highlighted
          ? isDark
            ? "bg-rose-500/20 text-rose-200"
            : "bg-rose-50 text-rose-700"
          : isDark
            ? "text-rose-300"
            : "text-rose-700"
        : highlighted
          ? isDark
            ? "bg-indigo-500/25 text-white"
            : "bg-indigo-50 text-indigo-800"
          : isDark
            ? "text-slate-200"
            : "text-slate-700"
    }`;

  const menuNode = (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      style={{ left: pos.left, top: pos.top }}
      className={`fixed z-[80] min-w-[204px] max-w-[270px] rounded-xl border p-1 shadow-2xl backdrop-blur-xl cg-modal-in ${
        isDark
          ? "bg-[#161A26]/98 border-white/15 text-slate-100"
          : "bg-white/98 border-slate-200 text-slate-900"
      }`}
    >
      {items.map((item, idx) => {
        const hasChildren = Boolean(item.children && item.children.length > 0);
        const isSubmenuOpen = hasChildren && openSubmenuId === item.id;
        const isActive = (idx === activeIdx || isSubmenuOpen) && !item.disabled;

        return (
          <React.Fragment key={item.id}>
            {item.separatorBefore && idx > 0 && (
              <div
                role="separator"
                className={`my-1 h-px ${isDark ? "bg-white/10" : "bg-slate-200"}`}
              />
            )}
            <div
              className="relative"
              onMouseEnter={() => {
                if (!item.disabled) {
                  setActiveIdx(idx);
                  setOpenSubmenuId(hasChildren ? item.id : null);
                }
              }}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup={hasChildren ? "menu" : undefined}
                aria-expanded={hasChildren ? isSubmenuOpen : undefined}
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  if (item.disabled) return;
                  if (hasChildren) {
                    setOpenSubmenuId((prev) => (prev === item.id ? null : item.id));
                    return;
                  }
                  onClose();
                  item.onSelect?.();
                }}
                className={renderItemClass(item, isActive)}
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  {item.icon && (
                    <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                {hasChildren ? (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                ) : (
                  item.shortcut && (
                    <kbd
                      className={`text-[11px] font-mono shrink-0 ${
                        isDark ? "text-slate-400" : "text-slate-500"
                      }`}
                    >
                      {item.shortcut}
                    </kbd>
                  )
                )}
              </button>

              {isSubmenuOpen && item.children && (
                <div
                  className={`absolute top-0 z-[85] ${
                    submenuFlipLeft ? "right-full pr-1" : "left-full pl-1"
                  }`}
                >
                  <div
                    role="menu"
                    aria-label={`${item.label} submenu`}
                    className={`min-w-[200px] max-w-[260px] rounded-xl border p-1 shadow-2xl backdrop-blur-xl ${
                      isDark
                        ? "bg-[#161A26]/98 border-white/15 text-slate-100"
                        : "bg-white/98 border-slate-200 text-slate-900"
                    }`}
                  >
                  {item.children.map((child, childIdx) => (
                    <React.Fragment key={child.id}>
                      {child.separatorBefore && childIdx > 0 && (
                        <div
                          role="separator"
                          className={`my-1 h-px ${isDark ? "bg-white/10" : "bg-slate-200"}`}
                        />
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={child.disabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (child.disabled) return;
                          onClose();
                          child.onSelect?.();
                        }}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          child.danger
                            ? isDark
                              ? "text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
                              : "text-rose-700 hover:bg-rose-50"
                            : isDark
                              ? "text-slate-200 hover:bg-indigo-500/25 hover:text-white"
                              : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0 truncate">
                          {child.icon && (
                            <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
                              {child.icon}
                            </span>
                          )}
                          <span className="truncate">{child.label}</span>
                        </span>
                        {child.shortcut && (
                          <kbd
                            className={`text-[11px] font-mono shrink-0 ${
                              isDark ? "text-slate-400" : "text-slate-500"
                            }`}
                          >
                            {child.shortcut}
                          </kbd>
                        )}
                      </button>
                    </React.Fragment>
                  ))}
                  </div>
                </div>
              )}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(menuNode, document.body)
    : menuNode;
};
