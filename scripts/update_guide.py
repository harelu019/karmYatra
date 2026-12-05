with open('src/content/guideContent.ts', 'r', encoding='utf-8') as f:
    guide_content = f.read()

# Add Timer, Sliders to lucide-react imports if needed
if 'Timer' not in guide_content:
    guide_content = guide_content.replace(
        "import {\n  BookOpen,",
        "import {\n  BookOpen,\n  Timer,\n  Sliders,"
    )

focus_section = '''  {
    id: "focus",
    tabLabel: "Focus",
    href: "/focus",
    icon: Timer,
    shortDescription:
      "Distraction-free Pomodoro and Ultradian timer workspace with task linking, ambient audio, notes, and session analytics.",
    overview:
      "Focus gives you a dedicated deep-work environment. Link any task directly, play procedural ambient sounds (pink noise, brown noise, or binaural beats), jot down distractions in the Parking Lot, and analyze your focus habits in Focus Stats.",
    tips: [
      {
        title: "Match the mode to the cognitive demand",
        body: "Use Pomodoro (25m / 5m) for high-friction problem sets or review sessions. Switch to Ultradian (90m / 20m) for long creative sessions, coding sprints, or in-depth research.",
      },
      {
        title: "Park distractions instead of following them",
        body: "Whenever a random thought strikes ('check email', 'look up syllabus'), tap the Distraction Parking Lot, type it in 5 seconds, and return to flow. Your thought is safely saved without breaking focus.",
      },
      {
        title: "Procedural noise works 100% offline",
        body: "The built-in white, pink, and brown noise synthesizers run directly in your browser with zero network streaming. Binaural beats (Alpha 10Hz, Theta 6Hz, Gamma 40Hz) require stereo headphones.",
      },
      {
        title: "Use global shortcuts everywhere",
        body: "Press Shift+F anywhere in karmyatra. to instantly jump to the Focus workspace (and press Shift+F again to jump right back). Inside Focus, use Space to start/pause, S to skip, and E to end early.",
      },
    ],
  },
  {
    id: "settings",
    tabLabel: "Settings",
    href: "/settings",
    icon: Sliders,
    shortDescription:
      "Unified settings hub to customize focus timers, theme, audio preferences, notifications, security PIN, and data backup.",
    overview:
      "The Settings hub gives you granular control over every aspect of karmyatra. Changes apply immediately with live preview, and every single setting can be individually reset or backed up.",
    tips: [
      {
        title: "Instant live preview",
        body: "Timer durations, notification sounds, theme modes, and auto-start preferences update live across all open tabs without requiring a page refresh.",
      },
      {
        title: "Data portability & safety",
        body: "Export your complete karmyatra. configuration or Focus session logs to JSON or CSV anytime from the Backup & Data section.",
      },
    ],
  },'''

if 'id: "focus"' not in guide_content:
    # Insert before the last closing bracket of GUIDE_SECTIONS array
    # Find last occurrence of "];"
    last_idx = guide_content.rfind('];')
    if last_idx != -1:
        guide_content = guide_content[:last_idx] + focus_section + '\n' + guide_content[last_idx:]

with open('src/content/guideContent.ts', 'w', encoding='utf-8') as f:
    f.write(guide_content)

print("guideContent.ts updated successfully.")
