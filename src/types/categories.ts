export interface Category {
  id: string;
  name: string;
  color: string; // Hex color e.g. '#3b82f6'
  icon?: string; // Lucide icon name or emoji
  isSubject: boolean; // Counts as study subject (Physics, Chemistry, Maths, etc.)
  order: number;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: "cat_physics",
    name: "Physics",
    color: "#3b82f6", // Blue
    icon: "Atom",
    isSubject: true,
    order: 0,
    createdAt: new Date().toISOString(),
  },
  {
    id: "cat_chemistry",
    name: "Chemistry",
    color: "#10b981", // Emerald
    icon: "FlaskConical",
    isSubject: true,
    order: 1,
    createdAt: new Date().toISOString(),
  },
  {
    id: "cat_maths",
    name: "Maths",
    color: "#f59e0b", // Amber
    icon: "Calculator",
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
