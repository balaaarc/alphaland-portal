import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { Loading } from './components/ui'
import { useAuth } from './lib/auth'
import { configured } from './lib/supabase'
import { useState } from 'react'
import Login, { arrivedToSetPassword, MfaGate, NotConfigured, NotStaff, SetPassword } from './pages/Login'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Members = lazy(() => import('./pages/Members'))
const MemberProfile = lazy(() => import('./pages/MemberProfile'))
const CheckIn = lazy(() => import('./pages/CheckIn'))
const Invoice = lazy(() => import('./pages/Invoice'))
const Plans = lazy(() => import('./pages/Plans'))
const Discounts = lazy(() => import('./pages/Discounts'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Partners = lazy(() => import('./pages/Partners'))
const Staff = lazy(() => import('./pages/Staff'))
const Payroll = lazy(() => import('./pages/Payroll'))
const Messages = lazy(() => import('./pages/Messages'))
const Reports = lazy(() => import('./pages/Reports'))
const Settings = lazy(() => import('./pages/Settings'))
const ImportMembers = lazy(() => import('./pages/ImportMembers'))
const Retention = lazy(() => import('./pages/Retention'))
const Leads = lazy(() => import('./pages/Leads'))
const Classes = lazy(() => import('./pages/Classes'))
const Shop = lazy(() => import('./pages/Shop'))
const Equipment = lazy(() => import('./pages/Equipment'))
const Feedback = lazy(() => import('./pages/Feedback'))
const Inbox = lazy(() => import('./pages/Inbox'))
const MemberHome = lazy(() => import('./pages/MemberHome'))

export default function App() {
  const { session, me, loading } = useAuth()
  const [needPassword, setNeedPassword] = useState(arrivedToSetPassword)
  if (!configured) return <NotConfigured />
  if (loading) return <Loading />
  if (!session) return <Login />
  if (needPassword) return <SetPassword onDone={() => setNeedPassword(false)} />
  if (me?.mfa_required && me.aal !== 'aal2') return <MfaGate />
  if (!me?.staff && me?.member) {
    // A member's own page: their plan, payments, classes and feedback.
    return (
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="invoices/:id" element={<Invoice />} />
          <Route path="*" element={<MemberHome />} />
        </Routes>
      </Suspense>
    )
  }
  if (!me?.staff) return <NotStaff />

  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="check-in" element={<CheckIn />} />
          <Route path="members" element={<Members />} />
          <Route path="members/import" element={<ImportMembers />} />
          <Route path="members/retention" element={<Retention />} />
          <Route path="members/:id" element={<MemberProfile />} />
          <Route path="leads" element={<Leads />} />
          <Route path="classes" element={<Classes />} />
          <Route path="shop" element={<Shop />} />
          <Route path="equipment" element={<Equipment />} />
          <Route path="feedback" element={<Feedback />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="messages" element={<Messages />} />
          <Route path="plans" element={<Plans />} />
          <Route path="discounts" element={<Discounts />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="partners" element={<Partners />} />
          <Route path="staff" element={<Staff />} />
          <Route path="payroll" element={<Payroll />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
        <Route path="invoices/:id" element={<Invoice />} />
      </Routes>
    </Suspense>
  )
}
