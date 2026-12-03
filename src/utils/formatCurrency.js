// Formats a number as Malaysian Ringgit, e.g. 12.5 -> "RM 12.50".
// Intl inserts a non-breaking space (U+00A0) after "RM"; we replace it
// with a normal space so DOM text queries in tests can match it plainly.
export function formatCurrency(amount, options = {}) {
  return new Intl.NumberFormat('en-MY', {
    style: 'currency',
    currency: 'MYR',
    minimumFractionDigits: 2,
    ...options,
  })
    .format(amount)
    .replace(/\u00A0/g, ' ')
}
