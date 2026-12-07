import { Link } from 'react-router-dom'
import { Loader2 } from 'lucide-react'

const VARIANTS = {
  primary:
    'bg-primary text-white hover:bg-primary/90 shadow-[0_6px_16px_rgba(62,54,176,0.3)]',
  secondary:
    'bg-white text-primary border border-primary/30 hover:bg-periwinkle/40',
  danger:
    'bg-expense text-white hover:bg-expense/90 shadow-[0_6px_16px_rgba(229,72,77,0.3)]',
}

const SIZES = {
  sm: 'px-3 py-1.5 text-sm gap-1.5',
  md: 'px-4 py-2.5 text-sm gap-2',
  lg: 'px-5 py-3 text-base gap-2',
}

/**
 * Shared button. Renders a normal <button> by default, or a React Router
 * <Link> when `to` is given, so navigation buttons look identical to
 * action buttons.
 */
export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  to,
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  ...rest
}) {
  const classes = [
    'inline-flex items-center justify-center whitespace-nowrap rounded-xl font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
    VARIANTS[variant],
    SIZES[size],
    disabled || loading ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer',
    className,
  ].join(' ')

  const content = (
    <>
      {loading && <Loader2 size={18} className="animate-spin" />}
      {children}
    </>
  )

  if (to && !disabled) {
    return (
      <Link to={to} className={classes} {...rest}>
        {content}
      </Link>
    )
  }

  return (
    <button type={type} disabled={disabled || loading} className={classes} {...rest}>
      {content}
    </button>
  )
}
