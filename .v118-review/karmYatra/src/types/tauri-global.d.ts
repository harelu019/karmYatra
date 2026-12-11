export {};

declare global {
  interface Window {
    __TAURI__?: {
      notification?: {
        isPermissionGranted(): Promise<boolean>;
        requestPermission(): Promise<string>;
        sendNotification(options: { title: string; body: string; extra?: Record<string, string> }): void | Promise<void>;
        onAction?(callback: (event: {
          actionId: string;
          notification?: { extra?: Record<string, unknown> } | null;
        }) => void): Promise<{ remove(): Promise<void> }>;
      };
      opener?: {
        openUrl(url: string): Promise<void>;
      };
    };
  }
}
