import { Skeleton } from '@/components/ui/skeleton';
import * as React from 'react';
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar, Trash2, BookOpen, AlertCircle, X, ShieldAlert, Sparkles } from 'lucide-react';
import type { SavedAnalysisReport } from '../types/reports';

interface AnalysisReportsProps {
  reports: SavedAnalysisReport[];
  loading: boolean;
  onDelete: (id: string) => Promise<void>;
}

export function AnalysisReports({ reports, loading, onDelete }: AnalysisReportsProps) {
  const [selectedReport, setSelectedReport] = useState<SavedAnalysisReport | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this report?')) return;
    setDeletingId(id);
    try {
      await onDelete(id);
    } catch (err) {
      console.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading && reports.length === 0) {
    return (
      <div className="flex flex-col gap-3.5">
        {[1, 2].map((i) => (
          <Skeleton key={i} className="h-28 rounded-2xl bg-card border border-border/50 p-5 flex flex-col gap-2.5">
            <div className="h-4 w-1/2 rounded bg-muted" />
            <div className="h-3 w-3/4 rounded bg-muted" />
            <div className="h-3 w-1/4 rounded bg-muted mt-2" />
          </Skeleton>
        ))}
      </div>
    );
  }

  if (reports.length === 0) {
    return (
      <div className="app-glass-surface flex flex-col items-center justify-center py-10 text-center border border-dashed border-border rounded-2xl p-6 bg-muted/10">
        <BookOpen className="w-8 h-8 text-muted-foreground/45 mb-2.5" />
        <h4 className="text-sm font-semibold text-foreground">No Saved Reports</h4>
        <p className="text-xs text-muted-foreground mt-1 max-w-xs leading-relaxed">
          Generate a reflection summary above to keep a dated snapshot here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      {reports.map((report, index) => {
        const dateStr = new Date(report.timestamp).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

        // Extract first 100 characters of markdown content for preview
        const cleanPreview = report.content
          .replace(/[#*`\-]/g, '') // remove markdown symbols
          .substring(0, 120) + '...';

        return (
          <motion.div
            key={report.id}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: index * 0.05 }}
            onClick={() => setSelectedReport(report)}
            className="app-glass-surface group rounded-2xl border border-border/60 bg-card hover:border-primary/45 p-5 cursor-pointer shadow-sm hover:shadow-md transition-all duration-200 flex flex-col gap-2.5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-sm sm:text-base leading-snug tracking-tight text-foreground group-hover:text-primary transition-colors">
                  {report.title}
                </h3>
                <p className="text-xs text-muted-foreground/80 mt-1 flex items-center gap-1.5 font-medium">
                  <Calendar className="w-3.5 h-3.5" />
                  {dateStr}
                  
                  {/* Offline flag */}
                  {report.generatedOffline && (
                    <span className="flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 text-[9px] font-bold uppercase tracking-wider shrink-0 border border-amber-500/20">
                      Offline
                    </span>
                  )}
                </p>
              </div>

              {/* Delete button */}
              <button
                onClick={(e) => handleDelete(e, report.id)}
                disabled={deletingId === report.id}
                className="p-2 rounded-lg hover:bg-rose-500/10 hover:text-rose-500 text-muted-foreground transition-all shrink-0"
                title="Delete Report"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground/85 leading-relaxed font-normal">
              {cleanPreview}
            </p>

            <span className="text-xs font-bold text-primary flex items-center gap-1 mt-1 group-hover:underline">
              View Full Report &rarr;
            </span>
          </motion.div>
        );
      })}

      {/* View Full Report Modal */}
      <AnimatePresence>
        {selectedReport && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 surface-tint p-0 sm:p-4">
            {/* Backdrop */}
            <div className="absolute inset-0" onClick={() => setSelectedReport(null)} />

            {/* Modal Body */}
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              role="dialog" aria-modal="true" aria-label="Full analysis report"
              className="app-glass-surface app-popup-surface relative z-10 w-full sm:max-w-2xl bg-card border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] sm:max-h-[80vh]"
            >
              {/* Header */}
              <div className="flex items-center justify-between p-5 border-b border-border/50 shrink-0">
                <div>
                  <h3 className="font-bold text-base sm:text-lg text-foreground">
                    {selectedReport.title}
                  </h3>
                  {selectedReport.generatedOffline && (
                    <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full w-fit uppercase tracking-wider">
                      Generated Offline
                    </div>
                  )}
                </div>
                <button
                  onClick={() => setSelectedReport(null)}
                  className="p-1 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Report Markdown Content */}
              <div className="flex-1 overflow-y-auto p-6 text-sm text-foreground leading-relaxed prose prose-invert max-w-none scrollbar-thin">
                {selectedReport.content.split('\n').map((line, idx) => {
                  if (line.startsWith('## ')) {
                    return <h2 key={idx} className="text-base sm:text-lg font-bold text-foreground mt-4 mb-2">{line.replace('## ', '')}</h2>;
                  }
                  if (line.startsWith('### ')) {
                    return <h3 key={idx} className="text-sm sm:text-base font-bold text-primary mt-3.5 mb-1.5">{line.replace('### ', '')}</h3>;
                  }
                  if (line.startsWith('- ')) {
                    return <li key={idx} className="ml-4 list-disc text-muted-foreground py-0.5">{line.replace('- ', '')}</li>;
                  }
                  if (line.trim() === '') {
                    return <div key={idx} className="h-2.5" />;
                  }
                  return <p key={idx} className="text-muted-foreground/90 my-1">{line}</p>;
                })}
              </div>

              {/* Footer */}
              <div className="app-glass-surface p-4 border-t border-border/50 bg-muted/20 shrink-0 flex justify-end">
                <button
                  onClick={() => setSelectedReport(null)}
                  className="h-10 px-5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-md transition-all"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
