import { themeFamily, oppositeTheme } from '@/lib/themes';
import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { useSettings } from "@/context/SettingsContext";
import { Button } from "@/components/ui/button";
import { transitionTheme } from "@/utils/themeTransition";

export function ThemeToggle() {
  const { resolvedTheme, systemTheme, updateSetting } = useSettings();

  const isDark = themeFamily(resolvedTheme, systemTheme) === "dark";

  const handleToggle = () => {
    const nextTheme = oppositeTheme(resolvedTheme, systemTheme);
    transitionTheme(() => {
      updateSetting("theme", nextTheme).catch(() => {});
    });
  };

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={handleToggle}
      title={`Switch to ${isDark ? "light" : "dark"} theme`}
      data-testid="button-theme-toggle"
    >
      <Sun className="h-5 w-5 rotate-0 scale-100 transition-transform dark:-rotate-90 dark:scale-0 text-amber-500" />
      <Moon className="absolute h-5 w-5 rotate-90 scale-0 transition-transform dark:rotate-0 dark:scale-100 text-violet-300" />
      <span className="sr-only">Toggle theme</span>
    </Button>
  );
}

