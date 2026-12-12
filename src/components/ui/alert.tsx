import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './utils.ts';

const alertVariants = cva('w-full rounded-lg border px-3 py-2 text-sm', {
  variants: {
    variant: {
      default: 'border-stroke bg-surface text-ink',
      destructive: 'border-[#a12c25]/25 bg-[#a12c25]/5 text-[#a12c25]',
    },
  },
  defaultVariants: { variant: 'default' },
});

type AlertProps = ComponentProps<'div'> & VariantProps<typeof alertVariants>;

export function Alert({ className, variant, ...props }: AlertProps) {
  return <div data-slot="alert" role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}
