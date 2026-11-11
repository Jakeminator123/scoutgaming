import {type ComponentProps} from 'react';
import {Slot} from '@radix-ui/react-slot';
import {cva,type VariantProps} from 'class-variance-authority';
import {clsx,type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';

// Det som finns kvar av gamla Admins kit (docs/plans/DESIGNSYSTEM.md): knappen och cn, som talets kort
// (dealer-tal.tsx) och kitets dialog (dialog.tsx) använder inne i verktygsytan. Allt annat har flyttat till
// portalens delar (components/portal/ui.tsx och form.tsx). Tailwind med --sg-* ur packages/ui/tokens.css.
export function cn(...inputs:ClassValue[]) { return twMerge(clsx(inputs)); }

export const focusRing='focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sg-mark focus-visible:ring-offset-2 focus-visible:ring-offset-sg-surface';
export const buttonVariants=cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg border font-semibold no-underline transition-[background-color,border-color,color,box-shadow] duration-150 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 '+focusRing,
  {variants:{
    variant:{
      primary:'border-transparent bg-sg-lime text-sg-on-accent hover:bg-sg-lime-hover',
      secondary:'border-sg-border bg-sg-surface text-sg-text hover:border-sg-strong hover:bg-sg-surface-2',
      ghost:'border-transparent bg-transparent text-sg-muted hover:bg-sg-hover hover:text-sg-text',
      ink:'border-transparent bg-sg-ink text-sg-side-text hover:opacity-90',
      danger:'border-sg-border bg-sg-surface text-sg-danger hover:border-sg-danger-line hover:bg-sg-danger-bg',
      destructive:'border-transparent bg-sg-danger text-sg-surface hover:opacity-90',
      link:'h-auto border-0 bg-transparent p-0 text-sg-accent-text underline-offset-4 hover:underline',
    },
    // md and icon are 40 px (docs/design/README.md, R2). sm and icon-sm are for dense rows on a mouse and
    // grow to 40 px on a touch screen.
    size:{sm:'h-8 px-3 text-[12.5px] pointer-coarse:h-10',md:'h-10 px-4 text-[13px]',lg:'h-11 px-5 text-sm',icon:'size-10 p-0','icon-sm':'size-8 p-0 pointer-coarse:size-10'},
  },defaultVariants:{variant:'secondary',size:'md'}});
/** `asChild` styles the single child (a Link) as the button instead of rendering a <button>. */
export function Button({className,variant,size,asChild=false,type='button',...props}:ComponentProps<'button'>&VariantProps<typeof buttonVariants>&{asChild?:boolean}) {
  if(asChild)return <Slot className={cn(buttonVariants({variant,size}),className)} {...props as ComponentProps<typeof Slot>}/>;
  return <button type={type} className={cn(buttonVariants({variant,size}),className)} {...props}/>;
}
