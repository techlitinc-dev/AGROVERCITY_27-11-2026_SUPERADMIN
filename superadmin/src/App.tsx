import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute, PublicOnlyRoute } from './components/ProtectedRoute';
import AmsChatsPage from './pages/AmsChatsPage';
import AmsOverviewPage from './pages/AmsOverviewPage';
import AuditPage from './pages/AuditPage';
import CommonViewPage from './pages/CommonViewPage';
import DashboardPage from './pages/DashboardPage';
import EquipmentOwnerChatsPage from './pages/EquipmentOwnerChatsPage';
import EquipmentOwnerOverviewPage from './pages/EquipmentOwnerOverviewPage';
import EquipmentOwnerViewPage from './pages/EquipmentOwnerViewPage';
import FarmLandlordChatsPage from './pages/FarmLandlordChatsPage';
import FarmLandlordOverviewPage from './pages/FarmLandlordOverviewPage';
import FarmLandlordViewPage from './pages/FarmLandlordViewPage';
import GurukulChatsPage from './pages/GurukulChatsPage';
import GurukulOverviewPage from './pages/GurukulOverviewPage';
import GurukulViewPage from './pages/GurukulViewPage';
import FarmerChatsPage from './pages/FarmerChatsPage';
import FarmerOverviewPage from './pages/FarmerOverviewPage';
import FarmerViewPage from './pages/FarmerViewPage';
import KycQueuePage from './pages/KycQueuePage';
import LoginPage from './pages/LoginPage';
import MilkVendorChatsPage from './pages/MilkVendorChatsPage';
import MilkVendorOverviewPage from './pages/MilkVendorOverviewPage';
import MilkVendorViewPage from './pages/MilkVendorViewPage';
import OpsFeaturePage from './pages/OpsFeaturePage';
import OpsHomePage from './pages/OpsHomePage';
import PersonaFeaturePage from './pages/PersonaFeaturePage';
import PersonasDashboardPage from './pages/PersonasDashboardPage';
import PersonaOpsHome from './pages/PersonaOpsHome';
import ProfilePage from './pages/ProfilePage';
import ReportsPage from './pages/ReportsPage';
import TransporterChatsPage from './pages/TransporterChatsPage';
import TransporterOverviewPage from './pages/TransporterOverviewPage';
import TransporterViewPage from './pages/TransporterViewPage';
import UserDetailPage from './pages/UserDetailPage';
import UsersDirectoryPage from './pages/UsersDirectoryPage';
import VyapariChatsPage from './pages/VyapariChatsPage';
import VyapariOverviewPage from './pages/VyapariOverviewPage';
import VyapariViewPage from './pages/VyapariViewPage';
import WomenHubOverviewPage from './pages/WomenHubOverviewPage';
import WomenHubChatsPage from './pages/WomenHubChatsPage';
import WomenHubDirectoryPage from './pages/WomenHubDirectoryPage';
import WomenHubViewPage from './pages/WomenHubViewPage';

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
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/ops" element={<OpsHomePage />} />
        <Route path="/ops/:featureKey" element={<OpsFeaturePage />} />
        <Route path="/common/:view" element={<CommonViewPage />} />
        <Route path="/personas" element={<PersonasDashboardPage />} />
        <Route path="/personas/agri-market-seller" element={<AmsOverviewPage />} />
        <Route path="/personas/agri-market-seller/chats" element={<AmsChatsPage />} />
        <Route path="/personas/agri-market-seller/:feature" element={<PersonaFeaturePage />} />
        <Route path="/personas/agri-vyapari" element={<VyapariOverviewPage />} />
        <Route path="/personas/agri-vyapari/chats" element={<VyapariChatsPage />} />
        <Route path="/personas/agri-vyapari/:view" element={<VyapariViewPage />} />
        <Route path="/personas/equipment-owner" element={<EquipmentOwnerOverviewPage />} />
        <Route path="/personas/equipment-owner/chats" element={<EquipmentOwnerChatsPage />} />
        <Route path="/personas/equipment-owner/:view" element={<EquipmentOwnerViewPage />} />
        <Route path="/personas/farm-landlord" element={<FarmLandlordOverviewPage />} />
        <Route path="/personas/farm-landlord/chats" element={<FarmLandlordChatsPage />} />
        <Route path="/personas/farm-landlord/:view" element={<FarmLandlordViewPage />} />
        <Route path="/personas/farmer" element={<FarmerOverviewPage />} />
        <Route path="/personas/farmer/chats" element={<FarmerChatsPage />} />
        <Route path="/personas/farmer/:view" element={<FarmerViewPage />} />
        <Route path="/personas/gurukul-instructor" element={<GurukulOverviewPage />} />
        <Route path="/personas/gurukul-instructor/chats" element={<GurukulChatsPage />} />
        <Route path="/personas/gurukul-instructor/:view" element={<GurukulViewPage />} />
        <Route path="/personas/milk-vendor" element={<MilkVendorOverviewPage />} />
        <Route path="/personas/milk-vendor/chats" element={<MilkVendorChatsPage />} />
        <Route path="/personas/milk-vendor/:view" element={<MilkVendorViewPage />} />
        <Route path="/personas/transporter" element={<TransporterOverviewPage />} />
        <Route path="/personas/transporter/chats" element={<TransporterChatsPage />} />
        <Route path="/personas/transporter/:view" element={<TransporterViewPage />} />
        <Route path="/personas/women-hub" element={<WomenHubOverviewPage />} />
        <Route path="/personas/women-hub/chats" element={<WomenHubChatsPage />} />
        <Route path="/personas/women-hub/businesses" element={<WomenHubDirectoryPage view="businesses" />} />
        <Route path="/personas/women-hub/enquiries" element={<WomenHubDirectoryPage view="enquiries" />} />
        <Route path="/personas/women-hub/:view" element={<WomenHubViewPage />} />
        <Route path="/personas/:personaKey" element={<PersonaOpsHome />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
