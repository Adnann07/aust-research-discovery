import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from '@/components/Layout'
import { StudentGate } from '@/components/StudentGate'
import { DataProvider } from '@/hooks/useDataset'
import { StudentProvider } from '@/hooks/useStudent'
import { SearchPage } from '@/pages/SearchPage'
import { FacultyPage } from '@/pages/FacultyPage'
import { PublicationsPage } from '@/pages/PublicationsPage'
import { ProjectsPage } from '@/pages/ProjectsPage'
import { TopicsPage } from '@/pages/TopicsPage'
import { AboutPage } from '@/pages/AboutPage'
import { AdminPage } from '@/pages/AdminPage'

export default function App() {
  return (
    <BrowserRouter>
      <DataProvider>
        <StudentProvider>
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
              <Route path="*" element={<SearchPage />} />
            </Route>
          </Routes>
        </StudentProvider>
      </DataProvider>
    </BrowserRouter>
  )
}
