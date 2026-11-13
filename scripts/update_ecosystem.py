import re

# 1. Update Navbar.tsx
with open('src/components/Navbar.tsx', 'r', encoding='utf-8') as f:
    nav_content = f.read()

# Add Settings and Timer to lucide-react imports if not present
if 'Settings' not in nav_content:
    nav_content = nav_content.replace(
        "import { Keyboard, LogOut, User, Menu, X, HelpCircle } from \"lucide-react\";",
        "import { Keyboard, LogOut, User, Menu, X, HelpCircle, Settings, Timer } from \"lucide-react\";"
    )

# Add Focus to NAV_LINKS
if 'href: "/focus"' not in nav_content:
    nav_content = nav_content.replace(
        '  { href: "/", label: "Today" },',
        '  { href: "/", label: "Today" },\n  { href: "/focus", label: "Focus" },'
    )

# Add Settings to DropdownMenuContent before Sign out
settings_dropdown = '''                <Link href="/settings">
                  <DropdownMenuItem className="cursor-pointer mx-1 rounded-xl">
                    <Settings className="w-4 h-4 mr-2" />
                    Settings
                  </DropdownMenuItem>
                </Link>
                <DropdownMenuSeparator />'''

if 'href="/settings"' not in nav_content:
    nav_content = nav_content.replace(
        '                <DropdownMenuSeparator />\n                <DropdownMenuItem\n                  onClick={handleSignOut}',
        settings_dropdown + '\n                <DropdownMenuItem\n                  onClick={handleSignOut}'
    )

# Add Settings and Focus to mobile navigation overlay
mobile_settings = '''              <Link
                href="/settings"
                onClick={() => setIsOpen(false)}
                className={`w-full px-4 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
                  location === "/settings"
                    ? "bg-primary/10 text-primary"
                    : "hover:bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                Settings
              </Link>'''

if 'href="/settings"' in nav_content and 'Settings className="w-3.5 h-3.5"' not in nav_content:
    nav_content = nav_content.replace(
        '              <div className="h-px bg-border/60 my-1" />',
        '              <div className="h-px bg-border/60 my-1" />\n' + mobile_settings
    )

with open('src/components/Navbar.tsx', 'w', encoding='utf-8') as f:
    f.write(nav_content)

print("Navbar.tsx updated successfully.")
