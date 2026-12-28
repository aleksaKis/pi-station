import { Navigate, Route, Routes } from "react-router-dom";
import { useTelemetry } from "./lib/useTelemetry";
import { Layout } from "./components/Layout";
import { OverviewPage } from "./pages/OverviewPage";
import { SystemPage } from "./pages/SystemPage";
import { EnvironmentPage } from "./pages/EnvironmentPage";
import { CameraPage } from "./pages/CameraPage";
import { RecordingsPage } from "./pages/RecordingsPage";
import { ServicesPage } from "./pages/ServicesPage";
import { HomelabPage } from "./pages/HomelabPage";

export default function App() {
  const telemetry = useTelemetry();

  return (
    <Layout telemetry={telemetry}>
      <Routes>
        <Route path="/" element={<OverviewPage telemetry={telemetry} />} />
        <Route path="/system" element={<SystemPage telemetry={telemetry} />} />
        <Route path="/environment" element={<EnvironmentPage telemetry={telemetry} />} />
        <Route path="/camera" element={<CameraPage telemetry={telemetry} />} />
        <Route path="/recordings" element={<RecordingsPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/homelab" element={<HomelabPage telemetry={telemetry} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
