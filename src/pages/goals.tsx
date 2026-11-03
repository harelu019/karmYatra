import { GoalStack } from "@/components/GoalStack";

export default function Goals() {
  return (
    <div className="min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="relative flex-1 w-full py-5 sm:py-7">
        <div className="mx-auto w-full max-w-6xl px-3 sm:px-4 md:px-6">
          <GoalStack />
        </div>
      </main>
    </div>
  );
}
