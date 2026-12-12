import type { ComponentProps } from 'react';
import { cn } from './utils.ts';

export function Badge({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="badge"
      className={cn('inline-flex w-fit shrink-0 items-center justify-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', className)}
      {...props}
    />
  );
}
