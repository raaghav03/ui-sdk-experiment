import type { ComponentProps } from "react";

// shadcn/ui New York card, using Flight Lab's surface and border tokens.
export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={`flex min-w-0 flex-col rounded-xl border border-stroke bg-surface py-6 text-ink shadow-sm ${className}`}
      {...props}
    />
  );
}

export function CardContent({ className = "", ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={`px-6 ${className}`} {...props} />;
}
