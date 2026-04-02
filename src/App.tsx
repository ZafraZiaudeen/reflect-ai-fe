import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AuthSync } from './components/AuthSync'
import { ProtectedRoute } from './components/ProtectedRoute'
import { AuthPage } from './pages/AuthPage'
import { DashboardPage } from './pages/DashboardPage'
import { LandingPage } from './pages/LandingPage'
import { SessionPage } from './pages/SessionPage'

function LegacySessionRedirect() {
  const { sessionId } = useParams<{ sessionId: string }>()

  if (!sessionId) {
    return <Navigate to="/app" replace />
  }

  return <Navigate to={`/app/sessions/${sessionId}`} replace />
}

function App() {
  return (
    <>
      <AuthSync />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/sign-in/*" element={<AuthPage mode="sign-in" />} />
        <Route path="/sign-up/*" element={<AuthPage mode="sign-up" />} />

        <Route path="/app" element={<ProtectedRoute />}>
          <Route index element={<DashboardPage />} />
          <Route path="sessions/:sessionId" element={<SessionPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route path="/sessions/:sessionId" element={<LegacySessionRedirect />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default App
