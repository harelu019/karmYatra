export interface Category {
  id: string;
  name: string;
  color: string; // Hex color e.g. '#3b82f6'
  icon?: string; // Lucide icon name or emoji
  isSubject: boolean; // Marks a category as a focus area
  order: number;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: "cat_learning",
    name: "Learning",
    color: "#3b82f6", // Blue
    icon: "BookOpen",
    isSubject: true,
    order: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: "cat_work",
    name: "Work",
    color: "#10b981", // Emerald
    icon: "Briefcase",
    isSubject: true,
    order: 1,
    createdAt: new Date().toISOString(),
  },
  {
    id: "cat_personal",
    name: "Personal",
    color: "#f59e0b", // Amber
    icon: "Heart",
    isSubject: true,
    order: 2,
    createdAt: new Date().toISOString(),
  },
  {
    id: "cat_general",
    name: "General",
    color: "#8b5cf6", // Purple
    icon: "Bookmark",
    isSubject: false,
    order: 3,
    createdAt: new Date().toISOString(),
  },
];
