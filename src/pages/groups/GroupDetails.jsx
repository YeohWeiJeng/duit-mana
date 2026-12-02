import { useParams, Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import MainLayout from '../../components/layout/MainLayout'
import PlaceholderPage from '../../components/common/PlaceholderPage'

export default function GroupDetails() {
  const { id } = useParams()

  return (
    <MainLayout title="Group Details">
      <Link
        to="/groups"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary/80"
      >
        <ArrowLeft size={16} />
        Back to Groups
      </Link>
      <PlaceholderPage
        title={`Group ${id}`}
        note="Group members, shared expenses and who owes whom — coming in Phase 6."
      />
    </MainLayout>
  )
}
