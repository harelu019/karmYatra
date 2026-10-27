import * as React from 'react';
import { useState } from 'react';
import { AppSidebar } from './AppSidebar';
import { AppHeader } from './AppHeader';

interface MainLayoutProps {
  children: React.ReactNode;
  onOpenQuickAdd?: (initialText?: string) => void;
  onOpenSearch?: () => void;
}

export function MainLayout({ children, onOpenQuickAdd, onOpenSearch }: MainLayoutProps) {
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const handleQuickAdd = () => {
    if (onOpenQuickAdd) {
      onOpenQuickAdd();
    } else {
      window.dispatchEvent(new CustomEvent('lumina_open_quick_add', { detail: { initialText: '' } }));
    }
  };

  const handleSearch = () => {
    if (onOpenSearch) {
      onOpenSearch();
    } else {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    }
  };

  return (
    <div className="min-h-screen flex bg-background text-foreground overflow-x-hidden lumina-mesh-bg">
      {/* Collapsible Sidebar */}
      <AppSidebar
        isMobileOpen={isMobileOpen}
        onMobileClose={() => setIsMobileOpen(false)}
        onOpenQuickAdd={handleQuickAdd}
        onOpenSearch={handleSearch}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <AppHeader
          onOpenMobileMenu={() => setIsMobileOpen(true)}
          onOpenQuickAdd={handleQuickAdd}
        />
        <main className="flex-1 pb-16 md:pb-8">
          {children}
        </main>
      </div>
    </div>
  );
}
