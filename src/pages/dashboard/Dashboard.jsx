import MainLayout from '../../components/layout/MainLayout'
import PlaceholderPage from '../../components/common/PlaceholderPage'

export default function Dashboard() {
  return (
    <MainLayout title="Dashboard">
      <PlaceholderPage
        title="Dashboard"
        note="Financial summary, account balances, recent transactions and quick actions — coming in Phase 2."
      />
    </MainLayout>
  )
}
