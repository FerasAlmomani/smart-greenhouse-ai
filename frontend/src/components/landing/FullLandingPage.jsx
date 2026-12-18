import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightIcon,
  BeakerIcon,
  ChartBarIcon,
  CpuChipIcon,
  DevicePhoneMobileIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from '@heroicons/react/24/outline';

// Team photos are 256x256 WebP crops (shown at up to 112 CSS px, so sharp on 2x screens).
const photo = (name) => `${import.meta.env.BASE_URL}Photos/${encodeURIComponent(name)}.webp`;

const TEAM = [
  { name: 'Feras Almomani', role: 'Team leader', focus: 'Full-stack development & UI/UX', img: 'Feras Almomani' },
  { name: 'Rama Almomani', role: 'Team member', focus: 'Hardware, IoT integration & database', img: 'Rama Almomani' },
  { name: 'Tasneem Alomari', role: 'Team member', focus: 'Frontend development & UI/UX', img: 'Tasneem Alomari' },
  { name: 'Raghad Allaham', role: 'Team member', focus: 'Hardware design & sensor integration', img: 'Raghad Allahham' },
];

const FEATURES = [
  { icon: BeakerIcon, title: 'Live sensing', text: 'Soil moisture, temperature, humidity and tank level stream from an ESP8266 node every 10 seconds.' },
  { icon: SparklesIcon, title: 'AI-assisted irrigation', text: 'Google Gemini reviews each reading against agronomic rules and decides whether the pump should run.' },
  { icon: ShieldCheckIcon, title: 'Secure MQTT', text: 'Telemetry and pump commands travel over MQTT with TLS through HiveMQ Cloud.' },
  { icon: ChartBarIcon, title: 'History & trends', text: 'Readings are stored in MongoDB and charted per device so you can see every irrigation cycle.' },
  { icon: CpuChipIcon, title: 'Manual override', text: 'Take control of the pump from the dashboard at any time; automation resumes on its own.' },
  { icon: DevicePhoneMobileIcon, title: 'Anywhere access', text: 'A responsive React dashboard with dark and light themes works on desktop and phone.' },
];

const STACK = ['ESP8266 NodeMCU', 'DHT11', 'HC-SR04', 'Capacitive soil probe', 'MQTT / TLS', 'FastAPI', 'MongoDB', 'Gemini', 'React', 'Tailwind CSS'];

const Img = ({ name, alt, className }) => (
  <img
    src={photo(name)}
    alt={alt}
    width={256}
    height={256}
    loading="lazy"
    decoding="async"
    className={className}
    onError={(e) => {
      e.currentTarget.onerror = null;
      e.currentTarget.src = `https://placehold.co/300x300/0f766e/ffffff?text=${encodeURIComponent(alt[0])}`;
    }}
  />
);

export default function FullLandingPage() {
  return (
    <div className="min-h-screen overflow-hidden bg-[#070b14] text-slate-100">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-32 left-1/2 h-[36rem] w-[36rem] -translate-x-1/2 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="absolute right-0 top-[40rem] h-96 w-96 rounded-full bg-sky-500/10 blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{ backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '48px 48px' }}
        />
      </div>

      <nav className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5 font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </span>
          Smart Greenhouse
        </div>
        <div className="hidden items-center gap-8 text-sm text-slate-400 md:flex">
          <a href="#features" className="hover:text-white">Features</a>
          <a href="#how" className="hover:text-white">How it works</a>
          <a href="#team" className="hover:text-white">Team</a>
        </div>
        <Link to="/dashboard" className="rounded-lg bg-white/10 px-4 py-2 text-sm font-medium ring-1 ring-white/10 hover:bg-white/15">
          Dashboard
        </Link>
      </nav>

      <header className="relative mx-auto max-w-6xl px-6 pb-20 pt-16 text-center sm:pt-24">
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Graduation project · Yarmouk University
        </span>
        <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
          Irrigation that{' '}
          <span className="bg-gradient-to-r from-emerald-300 via-teal-300 to-sky-400 bg-clip-text text-transparent">thinks before it waters</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-slate-400">
          An IoT greenhouse that reads its soil, air and water tank, asks an AI model whether plants need water, and drives the pump
          on its own, all visible from one live dashboard.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            to="/dashboard"
            className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-3 font-semibold text-white shadow-xl shadow-emerald-500/25 hover:opacity-95"
          >
            Open live dashboard <ArrowRightIcon className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </Link>
          <a href="#how" className="rounded-xl px-6 py-3 font-semibold text-slate-300 ring-1 ring-white/10 hover:bg-white/5">
            How it works
          </a>
        </div>
        <div className="mx-auto mt-16 grid max-w-3xl grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ['4', 'sensors per node'],
            ['10 s', 'telemetry interval'],
            ['TLS', 'encrypted MQTT'],
            ['24/7', 'autonomous control'],
          ].map(([v, l]) => (
            <div key={l} className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4">
              <div className="text-2xl font-semibold">{v}</div>
              <div className="mt-1 text-xs text-slate-400">{l}</div>
            </div>
          ))}
        </div>
      </header>

      <section id="features" className="relative mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-center text-3xl font-semibold tracking-tight">What the system does</h2>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-6 transition hover:border-emerald-400/30 hover:bg-white/[0.05]">
              <Icon className="h-6 w-6 text-emerald-400" />
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="relative mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-center text-3xl font-semibold tracking-tight">How it works</h2>
        <ol className="mt-12 grid gap-4 md:grid-cols-4">
          {[
            ['Sense', 'The ESP8266 reads the soil probe, DHT11 and ultrasonic tank sensor and shows them on an LCD.'],
            ['Publish', 'Readings are published as JSON to an MQTT topic over TLS.'],
            ['Decide', 'The FastAPI backend stores the data and asks Gemini whether to irrigate.'],
            ['Act', 'A pump command goes back over MQTT and the relay switches the 12 V pump.'],
          ].map(([t, d], i) => (
            <li key={t} className="relative rounded-2xl border border-white/[0.06] bg-white/[0.03] p-6">
              <span className="text-sm font-semibold text-emerald-400">0{i + 1}</span>
              <h3 className="mt-2 font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 flex flex-wrap justify-center gap-2">
          {STACK.map((s) => (
            <span key={s} className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-300">
              {s}
            </span>
          ))}
        </div>
      </section>

      <section id="team" className="relative mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-center text-3xl font-semibold tracking-tight">The team</h2>
        <div className="mx-auto mt-12 flex max-w-xl flex-col items-center gap-5 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-6 text-center sm:flex-row sm:text-left">
          <Img name="Dr Ra'ad Alkhateeb" alt="Dr. Ra'ed M. Al-Khatib" className="h-24 w-24 rounded-2xl object-cover ring-2 ring-emerald-400/30" />
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-emerald-400">Supervisor</div>
            <div className="mt-1 text-lg font-semibold">Dr. Ra'ed M. Al-Khatib</div>
            <p className="mt-1 text-sm text-slate-400">Faculty of Information Technology & Computer Science, Yarmouk University</p>
          </div>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TEAM.map((m) => (
            <div key={m.name} className="group rounded-2xl border border-white/[0.06] bg-white/[0.03] p-5 text-center">
              <Img name={m.img} alt={m.name} className="mx-auto h-28 w-28 rounded-full object-cover ring-2 ring-white/10 transition group-hover:ring-emerald-400/40" />
              <div className="mt-4 font-semibold">{m.name}</div>
              <div className="text-xs font-medium text-emerald-400">{m.role}</div>
              <p className="mt-2 text-sm text-slate-400">{m.focus}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="relative border-t border-white/[0.06] py-8 text-center text-sm text-slate-500">
        Smart Greenhouse · Faculty of IT & CS, Yarmouk University · Built with ESP8266, FastAPI, React and Gemini
      </footer>
    </div>
  );
}
