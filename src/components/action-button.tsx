"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";

/** Small button that runs a server action, with optional confirmation. */
export function ActionButton({
  action,
  children,
  confirm,
  variant = "outline",
}: {
  action: () => Promise<void>;
  children: React.ReactNode;
  confirm?: string;
  variant?: "default" | "outline" | "destructive" | "ghost" | "secondary";
}) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(() => action());
      }}
    >
      {pending ? "…" : children}
    </Button>
  );
}
