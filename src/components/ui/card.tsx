import type { ComponentProps } from "react";
import { cn } from './utils.ts';

// shadcn/ui New York card, using Flight Lab's surface and border tokens.
export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn('flex min-w-0 flex-col rounded-xl border border-stroke bg-surface py-6 text-ink shadow-sm', className)}
      {...props}
    />
  );
}

export function CardContent({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn('px-6', className)} {...props} />;
}
