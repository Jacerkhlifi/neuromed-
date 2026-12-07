import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import AdminModelsPage from './pages/AdminModelsPage';
import DashboardPage from './pages/DashboardPage';
import DiagnosticPage from './pages/DiagnosticPage';
import HeartPredictPage from './pages/HeartPredictPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import ModelAnalyticsPage from './pages/ModelAnalyticsPage';
import NeuroPredictPage from './pages/NeuroPredictPage';
import SkinPredictPage from './pages/SkinPredictPage';
import NotFoundPage from './pages/NotFoundPage';
import PatientProfilePage from './pages/PatientProfilePage';
import PatientsHistoryPage from './pages/PatientsHistoryPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route
                index
                element={
                  <ProtectedRoute redirectPatientTo="/profile" allowedRoles={['clinician', 'admin']}>
                    <HomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="diagnostic"
                element={
                  <ProtectedRoute allowedRoles={['clinician', 'admin']}>
                    <DiagnosticPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="dashboard"
                element={
                  <ProtectedRoute allowedRoles={['clinician', 'admin']}>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="predict/heart"
                element={
                  <ProtectedRoute allowedRoles={['clinician', 'admin']}>
                    <HeartPredictPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="predict/neuro"
                element={
                  <ProtectedRoute allowedRoles={['clinician', 'admin']}>
                    <NeuroPredictPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="predict/skin"
                element={
                  <ProtectedRoute allowedRoles={['clinician', 'admin']}>
                    <SkinPredictPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="patients"
                element={
                  <ProtectedRoute allowedRoles={['clinician', 'admin']}>
                    <PatientsHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="models"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <ModelAnalyticsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="admin"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminModelsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="profile" element={<PatientProfilePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
