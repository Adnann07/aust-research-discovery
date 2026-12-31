import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { StudentGate } from "@/components/StudentGate";
import { DataProvider } from "@/hooks/useDataset";
import { StudentProvider } from "@/hooks/useStudent";
import { SearchPage } from "@/pages/SearchPage";
import { FacultyPage } from "@/pages/FacultyPage";
import { PublicationsPage } from "@/pages/PublicationsPage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { TopicsPage } from "@/pages/TopicsPage";
import { AboutPage } from "@/pages/AboutPage";
import { AdminPage } from "@/pages/AdminPage";
import { BuddyAuthProvider } from "@/hooks/useBuddyAuth";
import { BuddyAuthPage } from "@/pages/buddy/BuddyAuthPage";
import { BuddyLayout } from "@/pages/buddy/BuddyLayout";
import { BuddyFeedPage } from "@/pages/buddy/BuddyFeedPage";
import { BuddyTopicsPage } from "@/pages/buddy/BuddyTopicsPage";
import { BuddyPostFormPage } from "@/pages/buddy/BuddyPostFormPage";
import { BuddyPostPage } from "@/pages/buddy/BuddyPostPage";
import {
  BuddyInterestsPage,
  BuddyMyPostsPage,
} from "@/pages/buddy/BuddyMinePages";
import { BuddyProfilePage } from "@/pages/buddy/BuddyProfilePage";
import { BuddyModerationPage } from "@/pages/buddy/BuddyModerationPage";

export default function App() {
  return (
    <BrowserRouter>
      <DataProvider>
        <StudentProvider>
          <BuddyAuthProvider>
            <Routes>
              <Route path="/admin" element={<AdminPage />} />
              <Route
                element={
                  <StudentGate>
                    <Layout />
                  </StudentGate>
                }
              >
                <Route index element={<SearchPage />} />
                <Route path="faculty/:id" element={<FacultyPage />} />
                <Route path="publications" element={<PublicationsPage />} />
                <Route path="projects" element={<ProjectsPage />} />
                <Route path="topics" element={<TopicsPage />} />
                <Route path="about" element={<AboutPage />} />
                <Route path="buddy/auth" element={<BuddyAuthPage />} />
                <Route path="buddy" element={<BuddyLayout />}>
                  <Route index element={<BuddyFeedPage />} />
                  <Route path="topics" element={<BuddyTopicsPage />} />
                  <Route path="new" element={<BuddyPostFormPage />} />
                  <Route path="posts/:id" element={<BuddyPostPage />} />
                  <Route
                    path="posts/:id/edit"
                    element={<BuddyPostFormPage />}
                  />
                  <Route path="mine" element={<BuddyMyPostsPage />} />
                  <Route path="interests" element={<BuddyInterestsPage />} />
                  <Route path="profile" element={<BuddyProfilePage />} />
                  <Route path="moderation" element={<BuddyModerationPage />} />
                </Route>
                <Route path="*" element={<SearchPage />} />
              </Route>
            </Routes>
          </BuddyAuthProvider>
        </StudentProvider>
      </DataProvider>
    </BrowserRouter>
  );
}
