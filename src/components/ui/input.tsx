import * as React from "react";
import { cn } from "@/src/lib/utils";
export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn("input text-base md:text-sm", className)} {...props} />;
}
