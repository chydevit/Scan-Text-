import { CameraScanner } from './components/CameraScanner';
import { Toaster } from './components/ui/sonner';

export default function App() {
  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(255,213,128,0.18),_transparent_28%),radial-gradient(circle_at_top_right,_rgba(102,196,255,0.18),_transparent_30%),linear-gradient(180deg,#f5efe4_0%,#efe7d8_42%,#e5dcc9_100%)] text-slate-950">
      <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-4 sm:px-6 lg:px-8 lg:py-8">
        <CameraScanner />
      </main>
      <Toaster position="top-center" />
    </div>
  );
}
