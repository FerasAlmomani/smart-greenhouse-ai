import React, { lazy, Suspense } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import FullLandingPage from './components/landing/FullLandingPage';
import './index.css';

// The dashboard pulls in Chart.js, date-fns and the toast library, so it is split
// into its own chunk and only downloaded when someone opens it.
const Dashboard = lazy(() => import('./components/Dashboard'));

// HashRouter keeps deep links working on static hosts such as GitHub Pages.
export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<FullLandingPage />} />
        <Route
          path="/dashboard"
          element={
            <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
              <Dashboard />
            </Suspense>
          }
        />
      </Routes>
    </Router>
  );
}
