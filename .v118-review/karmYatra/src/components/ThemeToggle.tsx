import { themeFamily, oppositeTheme } from '@/lib/themes';
import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSettings } from "@/context/SettingsContext";
import { Button } from "@/components/ui/button";
import { transitionTheme } from "@/utils/themeTransition";

export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { settings, updateSetting } = useSettings();

  const activeTheme = resolvedTheme || theme || settings.theme || "light";
  const isDark = themeFamily(activeTheme) === "dark";

  const handleToggle = () => {
    const nextTheme = oppositeTheme(activeTheme);
    transitionTheme(() => {
      setTheme(nextTheme);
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

