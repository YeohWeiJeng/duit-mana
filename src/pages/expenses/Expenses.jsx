import MainLayout from '../../components/layout/MainLayout'
import PlaceholderPage from '../../components/common/PlaceholderPage'

export default function Expenses() {
  return (
    <MainLayout title="Expenses">
      <PlaceholderPage
        title="Expenses"
        note="Transaction list, filters and the add-transaction form — coming in Phase 3."
      />
    </MainLayout>
  )
}
