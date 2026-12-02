import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Pagination from '../components/common/Pagination'

describe('Pagination', () => {
  it('renders nothing for a single page', () => {
    const { container } = render(
      <Pagination page={1} totalPages={1} onPageChange={() => {}} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('shows all page numbers when total fits the window', () => {
    render(<Pagination page={2} totalPages={4} onPageChange={() => {}} />)
    for (const p of [1, 2, 3, 4]) {
      expect(screen.getByRole('button', { name: `Page ${p}` })).toBeInTheDocument()
    }
    expect(screen.queryByText('…')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('collapses long page lists with ellipsis around the current window', () => {
    render(<Pagination page={4} totalPages={9} onPageChange={() => {}} />)

    // Visible window: 2 3 4 5 6 (max 5 numbers, current centred)
    for (const p of [2, 3, 4, 5, 6]) {
      expect(screen.getByRole('button', { name: `Page ${p}` })).toBeInTheDocument()
    }
    // Edges collapsed
    expect(screen.queryByRole('button', { name: 'Page 1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Page 9' })).not.toBeInTheDocument()
    expect(screen.getAllByText('…')).toHaveLength(2)
  })

  it('navigates via Previous/Next and disables at the edges', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()
    render(<Pagination page={1} totalPages={3} onPageChange={onPageChange} />)

    expect(screen.getByRole('button', { name: /previous/i })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /next/i }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })
})
