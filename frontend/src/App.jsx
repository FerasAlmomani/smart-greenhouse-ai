import React from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import FullLandingPage from './components/landing/FullLandingPage';
import Dashboard from './components/Dashboard';
import './index.css';

// HashRouter keeps deep links working on static hosts such as GitHub Pages.
// The dashboard is the main demo link, so it stays in the main bundle; its
// Chart.js history chart is the part that loads lazily.
export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<FullLandingPage />} />
        <Route path="/dashboard" element={<Dashboard />} />
      </Routes>
    </Router>
  );
}
