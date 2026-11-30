import { BrowserRouter, Routes, Route } from 'react-router-dom'

function Dashboard() {
  return <h1>Dashboard</h1>
}

function Expenses() {
  return <h1>Expenses</h1>
}

function Community() {
  return <h1>Community</h1>
}

function Analytics() {
  return <h1>Analytics</h1>
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/expenses" element={<Expenses />} />
        <Route path="/community" element={<Community />} />
        <Route path="/analytics" element={<Analytics />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App