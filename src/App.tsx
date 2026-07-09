import { CameraScanner } from './components/CameraScanner';
import { Toaster } from './components/ui/sonner';

export default function App() {
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#070913] text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-200 antialiased">
      {/* Dynamic ambient backgrounds */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(16,185,129,0.05),transparent_45%),radial-gradient(circle_at_top_right,rgba(6,182,212,0.06),transparent_40%)] pointer-events-none" />
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.005)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.005)_1px,transparent_1px)] bg-[size:64px_64px] pointer-events-none" />
      
      <main className="relative z-10 mx-auto min-h-screen w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <CameraScanner />
      </main>
      <Toaster theme="dark" position="top-center" closeButton />
    </div>
  );
}

