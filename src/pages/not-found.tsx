import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-[60vh] w-full flex items-center justify-center bg-background">
      <Card className="w-full max-w-md mx-4">
        <CardContent className="pt-6">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-7 w-7 shrink-0 text-muted-foreground" aria-hidden="true" />
            <h1 className="text-xl font-semibold text-foreground">Page not found</h1>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}