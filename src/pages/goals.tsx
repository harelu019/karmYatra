import { GoalStack } from "@/components/GoalStack";

export default function Goals() {
  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full">
          <GoalStack />
        </div>
      </main>
    </div>
  );
}
