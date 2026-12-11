import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { clampSidebarWidth, projectSidebarDrag, SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from '@/utils/sidebarGeometry';

const COLLAPSED_KEY = 'lumina_sidebar_collapsed';
const WIDTH_KEY = 'lumina_sidebar_expanded_width';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

export function useResizableSidebar() {
  const [isCollapsed, setIsCollapsed] = useState(() => read(COLLAPSED_KEY) === 'true');
  const [expandedWidth, setExpandedWidth] = useState(() => {
    const saved = read(WIDTH_KEY);
    return saved === null ? SIDEBAR_DEFAULT_WIDTH : clampSidebarWidth(Number(saved));
  });
  const [isResizing, setIsResizing] = useState(false);
  const gesture = useRef<{ pointer: number; x: number; width: number; collapsed: boolean; lastWidth: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const animationFrame = useRef<number | null>(null);
  const pendingWidth = useRef<ReturnType<typeof projectSidebarDrag> | null>(null);

  const flushResize = useCallback(() => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    const next = pendingWidth.current;
    pendingWidth.current = null;
    if (next) {
      setIsCollapsed(next.collapsed);
      if (!next.collapsed) setExpandedWidth(next.width);
    }
  }, []);
  useEffect(() => () => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(COLLAPSED_KEY, String(isCollapsed)); } catch {}
    window.dispatchEvent(new CustomEvent('lumina_sidebar_collapse', { detail: isCollapsed }));
  }, [isCollapsed]);
  useEffect(() => {
    if (!isResizing) try { localStorage.setItem(WIDTH_KEY, String(expandedWidth)); } catch {}
  }, [expandedWidth, isResizing]);
  useEffect(() => {
    if (!isResizing) return;
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => { document.body.style.cursor = previousCursor; document.body.style.userSelect = previousSelect; };
  }, [isResizing]);

  const cancelResize = useCallback(() => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    pendingWidth.current = null;
    const start = gesture.current;
    if (!start) return;
    setIsCollapsed(start.collapsed);
    setExpandedWidth(start.lastWidth);
    suppressClick.current = start.moved;
    gesture.current = null;
    setIsResizing(false);
  }, []);
  useEffect(() => {
    if (!isResizing) return;
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); cancelResize(); } };
    const resize = () => { if (window.innerWidth < 768) cancelResize(); };
    window.addEventListener('keydown', key);
    window.addEventListener('resize', resize);
    window.addEventListener('blur', cancelResize);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('resize', resize); window.removeEventListener('blur', cancelResize); };
  }, [isResizing, cancelResize]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClick.current = false;
    gesture.current = {
      pointer: event.pointerId, x: event.clientX,
      width: event.currentTarget.parentElement?.getBoundingClientRect().width ?? (isCollapsed ? SIDEBAR_COLLAPSED_WIDTH : expandedWidth),
      collapsed: isCollapsed, lastWidth: expandedWidth, moved: false,
    };
    setIsResizing(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    if (!start || event.pointerId !== start.pointer) return;
    const delta = event.clientX - start.x;
    if (!start.moved && Math.abs(delta) < 4) return;
    start.moved = true;
    pendingWidth.current = projectSidebarDrag(start.width, start.collapsed, delta);
    if (animationFrame.current === null) animationFrame.current = requestAnimationFrame(flushResize);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.pointer !== event.pointerId) return;
    flushResize();
    suppressClick.current = gesture.current.moved;
    gesture.current = null;
    setIsResizing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const toggle = () => setIsCollapsed(current => !current);
  const onClick = () => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    toggle();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home') setIsCollapsed(true);
    else if (event.key === 'End') { setExpandedWidth(SIDEBAR_MAX_WIDTH); setIsCollapsed(false); }
    else if (event.key === 'Enter' || event.key === ' ') toggle();
    else if (event.key === 'ArrowLeft') {
      if (expandedWidth <= SIDEBAR_MIN_WIDTH) setIsCollapsed(true);
      else if (!isCollapsed) setExpandedWidth(clampSidebarWidth(expandedWidth - 16));
    } else if (isCollapsed) setIsCollapsed(false);
    else setExpandedWidth(clampSidebarWidth(expandedWidth + 16));
  };

  return {
    isCollapsed, setIsCollapsed, expandedWidth, isResizing,
    width: isCollapsed ? SIDEBAR_COLLAPSED_WIDTH : expandedWidth,
    handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancelResize, onLostPointerCapture: cancelResize, onClick, onKeyDown },
  };
}
