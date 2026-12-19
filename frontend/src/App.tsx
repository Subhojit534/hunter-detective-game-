import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './lib/auth';

import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import DashboardPage from './pages/DashboardPage';
import UploadPage from './pages/UploadPage';
import ProcessingPage from './pages/ProcessingPage';
import MissionMapPage from './pages/MissionMapPage';
import MissionStepPage from './pages/MissionStepPage';
import MissionVerdictPage from './pages/MissionVerdictPage';
import MissionResultsPage from './pages/MissionResultsPage';
import StudyHubPage from './pages/StudyHubPage';
import StudyLessonPage from './pages/StudyLessonPage';
import AnalyticsPage from './pages/AnalyticsPage';
import ProfilePage from './pages/ProfilePage';
import SettingsPage from './pages/SettingsPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/home" element={<HomePage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/upload" element={<UploadPage />} />
          <Route path="/processing/:caseId" element={<ProcessingPage />} />
          <Route path="/mission/:caseId" element={<MissionMapPage />} />
          <Route path="/mission/:caseId/step/:stepOrder" element={<MissionStepPage />} />
          <Route path="/mission/:caseId/verdict" element={<MissionVerdictPage />} />
          <Route path="/mission/:caseId/results" element={<MissionResultsPage />} />
          <Route path="/study" element={<StudyHubPage />} />
          <Route path="/study/:lessonId" element={<StudyLessonPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
