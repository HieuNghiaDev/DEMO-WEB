import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";

import ProtectedRoute from "./components/auth/ProtectedRoute";
import MainLayout from "./layouts/MainLayout";
import { AuthProvider } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { AppReleaseProvider } from "./contexts/AppReleaseContext";

import Login from "./pages/Login";
import ActivationPage from './features/authentication/ActivationPage';
import MfaSecurityPage from './features/authentication/MfaSecurityPage';
import MfaBackupCodesPage from './features/authentication/MfaBackupCodesPage';
import { MFA_BACKUP_CODES_PATH } from './utils/authNavigation';
import EmployeeRoom from "./pages/EmployeeRoom";
import OrganizationDesign from "./pages/OrganizationDesign";
import BusinessQuest from "./pages/BusinessQuest";
import QuickHistoryPage from './features/quick-history/QuickHistoryPage';
import VisaProgress from "./pages/VisaProgress";
import AIEmployees from "./pages/AI";
import ApprovalRoom from "./pages/ApprovalRoom";
import ChangePassword from "./pages/ChangePassword";
import SystemSettings from "./pages/system/SystemSettings";
import DeveloperConsolePage from "./pages/developer/DeveloperConsolePage";
import { lazy, Suspense } from "react";
import { LoadingState } from "./components/ui";

const DocumentCollectionMockupPage = lazy(() => import("./features/document-collection-mockup/DocumentCollectionMockupPage"));
const DriveWorkspacePage = lazy(() => import('./features/drive-workspace/DriveWorkspacePage'));

function App() {
  return (
    <ThemeProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <AuthProvider>
          <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/activate-account" element={<ActivationPage />} />
          <Route path={MFA_BACKUP_CODES_PATH} element={<MfaBackupCodesPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/change-password" element={<ChangePassword />} />
            <Route element={<AppReleaseProvider><MainLayout /></AppReleaseProvider>}>
              <Route path="/" element={<EmployeeRoom />} />
              <Route
                path="/organization"
                element={<OrganizationDesign />}
              />
              <Route path="/quests/*" element={<BusinessQuest />} />
              <Route path="/quick-history" element={<QuickHistoryPage />} />
              <Route path="/drive-workspace-v2" element={<Suspense fallback={<LoadingState message="Driveの案件フォルダーを開いています…" variant="page" />}><DriveWorkspacePage /></Suspense>} />
              <Route path="/visa-progress" element={<VisaProgress />} />
              <Route path="/ai" element={<AIEmployees />} />
              <Route path="/approvals" element={<ApprovalRoom />} />
              <Route path="/system" element={<SystemSettings />}>
                <Route path="mfa" element={<MfaSecurityPage />} />
                <Route path="password" element={<ChangePassword inSettings />} />
              </Route>
              <Route path="/developer" element={<DeveloperConsolePage />} />
              <Route path="/design/case-document-collection" element={<Suspense fallback={<LoadingState message="プレビューを読み込み中…" variant="page" />}><DocumentCollectionMockupPage /></Suspense>} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
