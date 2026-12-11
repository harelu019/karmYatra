import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackAction?: "reset" | "reload";
  onError?: (error: Error) => void;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[ErrorBoundary] Uncaught component error:", error, errorInfo);
    this.props.onError?.(error);
  }

  private handleReset = () => {
    if (this.props.fallbackAction === "reload") {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, error: undefined });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="app-glass-surface rounded-3xl border border-rose-500/30 bg-card/80 surface-tint p-6 text-center shadow-lg my-4 max-w-lg mx-auto space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-foreground">
            {this.props.fallbackTitle || "Something went wrong in this section"}
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {this.state.error?.message ||
              "An unexpected error occurred while rendering. Your data is safe."}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{this.props.fallbackAction === "reload" ? "Reload workspace" : "Try Again"}</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
