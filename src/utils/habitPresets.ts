import { HabitDefinition } from "../types/habits";

export interface HabitPreset {
  name: string;
  type: HabitDefinition["type"];
  unit?: string;
  targetAtLeast?: number;
  targetFocusMinutes?: number;
  categoryId?: string;
  minimumTarget?: number;
  description: string;
  icon: string;
}

export const BUILT_IN_HABIT_PRESETS: HabitPreset[] = [
  {
    name: "Physics Problem Solving",
    type: "time_based",
    targetFocusMinutes: 90,
    minimumTarget: 30,
    categoryId: "cat_physics",
    description: "Deep problem solving sessions for Physics (auto-tracked via Focus)",
    icon: "Atom",
  },
  {
    name: "Chemistry Revision & Notes",
    type: "time_based",
    targetFocusMinutes: 60,
    minimumTarget: 20,
    categoryId: "cat_chemistry",
    description: "Line-by-line NCERT reading and revision (auto-tracked via Focus)",
    icon: "FlaskConical",
  },
  {
    name: "Math 30 PYQs Target",
    type: "numerical",
    targetAtLeast: 30,
    minimumTarget: 10,
    unit: "questions",
    categoryId: "cat_maths",
    description: "Track numerical solved questions count daily with deficit backlog tracking",
    icon: "Calculator",
  },
  {
    name: "Morning Sunlight & Hydration",
    type: "checkmark",
    description: "500ml water and 15 mins morning sunlight upon waking up",
    icon: "Sun",
  },
  {
    name: "Night Reflection & Review",
    type: "checkmark",
    description: "Fill journal reflections and review tomorrow's plan before bed",
    icon: "Moon",
  },
  {
    name: "Exercise or Brisk Walk",
    type: "time_based",
    targetFocusMinutes: 30,
    minimumTarget: 15,
    description: "Cardio, weight training, or evening walk",
    icon: "Activity",
  },
];
