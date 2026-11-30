import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute, PublicOnlyRoute } from './components/ProtectedRoute';
import AmsOverviewPage from './pages/AmsOverviewPage';
import DashboardPage from './pages/DashboardPage';
import EquipmentOwnerOverviewPage from './pages/EquipmentOwnerOverviewPage';
import EquipmentOwnerViewPage from './pages/EquipmentOwnerViewPage';
import KycQueuePage from './pages/KycQueuePage';
import LoginPage from './pages/LoginPage';
import OpsFeaturePage from './pages/OpsFeaturePage';
import OpsHomePage from './pages/OpsHomePage';
import PersonaFeaturePage from './pages/PersonaFeaturePage';
import PersonaOpsHome from './pages/PersonaOpsHome';
import ProfilePage from './pages/ProfilePage';
import UserDetailPage from './pages/UserDetailPage';
import UsersDirectoryPage from './pages/UsersDirectoryPage';
import VyapariOverviewPage from './pages/VyapariOverviewPage';
import VyapariViewPage from './pages/VyapariViewPage';

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/users" element={<UsersDirectoryPage />} />
        <Route path="/users/:userId" element={<UserDetailPage />} />
        <Route path="/kyc" element={<KycQueuePage />} />
        <Route path="/ops" element={<OpsHomePage />} />
        <Route path="/ops/:featureKey" element={<OpsFeaturePage />} />
        <Route path="/personas/agri-market-seller" element={<AmsOverviewPage />} />
        <Route path="/personas/agri-market-seller/:feature" element={<PersonaFeaturePage />} />
        <Route path="/personas/agri-vyapari" element={<VyapariOverviewPage />} />
        <Route path="/personas/agri-vyapari/:view" element={<VyapariViewPage />} />
        <Route path="/personas/equipment-owner" element={<EquipmentOwnerOverviewPage />} />
        <Route path="/personas/equipment-owner/:view" element={<EquipmentOwnerViewPage />} />
        <Route path="/personas/:personaKey" element={<PersonaOpsHome />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
