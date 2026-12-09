import type { ComponentType } from 'react';
import {
  Atom,
  Bookmark,
  BookOpen,
  Brain,
  Calculator,
  Code,
  Coffee,
  Compass,
  Dumbbell,
  Globe,
  Heart,
  Laptop,
  Music,
  Palette,
  Sparkles,
  Target,
} from 'lucide-react';

/** Curated icon choices shared across Settings and quick Category pickers. */
export const CATEGORY_ICON_MAP: Record<string, ComponentType<{ className?: string }>> = {
  Bookmark,
  BookOpen,
  Code,
  Dumbbell,
  Palette,
  Brain,
  Atom,
  Heart,
  Sparkles,
  Calculator,
  Music,
  Globe,
  Compass,
  Target,
  Coffee,
  Laptop,
};

/** High-contrast preset swatches suitable for both light and dark surfaces. */
export const CATEGORY_COLOR_PALETTE = [
  '#8b5cf6', // Violet
  '#6366f1', // Indigo
  '#3b82f6', // Blue
  '#06b6d4', // Cyan
  '#14b8a6', // Teal
  '#10b981', // Emerald
  '#84cc16', // Lime
  '#f59e0b', // Amber
  '#f97316', // Orange
  '#ef4444', // Red
  '#ec4899', // Pink
  '#64748b', // Slate
] as const;

export function getCategoryIconComponent(iconName?: string | null) {
  if (iconName && iconName in CATEGORY_ICON_MAP) {
    return CATEGORY_ICON_MAP[iconName];
  }
  return Bookmark;
}
