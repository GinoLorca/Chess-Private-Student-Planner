import clsx from 'clsx'
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
type Size = 'sm' | 'md' | 'lg'

interface Look {
  variant?: Variant
  size?: Size
  icon?: ReactNode
  block?: boolean
}
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, Look {}

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink hover:bg-accent-strong shadow-card',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  soft: 'bg-accent-soft text-accent-strong hover:brightness-95',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-danger-soft text-danger hover:brightness-95',
}

// Every size clears Apple's 44pt touch target; "sm" is for dense rows where
// the whole row is already the tap target.
const sizes: Record<Size, string> = {
  sm: 'h-9 px-3 text-[13px] gap-1.5',
  md: 'h-11 px-4 text-[15px] gap-2',
  lg: 'h-13 px-5 text-[16px] gap-2',
}

const look = ({ variant = 'secondary', size = 'md', block }: Look, className?: string) =>
  clsx(
    'inline-flex items-center justify-center rounded-xl font-semibold whitespace-nowrap transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
    variants[variant],
    sizes[size],
    block && 'w-full',
    className,
  )

export function Button({ variant, size, icon, block, className, children, ...rest }: ButtonProps) {
  return (
    <button {...rest} className={look({ variant, size, block }, className)}>
      {icon}
      {children}
    </button>
  )
}

/** A link that looks like a button. */
export function LinkButton({ variant, size, icon, block, className, children, ...rest }: ComponentProps<'a'> & Look) {
  return (
    <a {...rest} className={look({ variant, size, block }, className)}>
      {icon}
      {children}
    </a>
  )
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={clsx(
        'grid h-11 w-11 place-items-center rounded-xl text-ink-2 transition hover:bg-surface-2 hover:text-ink active:scale-95 disabled:opacity-40',
        className,
      )}
    >
      {children}
    </button>
  )
}
