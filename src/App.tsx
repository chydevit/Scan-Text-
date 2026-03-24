/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CameraScanner } from './components/CameraScanner';
import { Toaster } from './components/ui/sonner';

export default function App() {
  return (
    <div className="min-h-screen bg-[#07131d] text-white">
      <main className="mx-auto flex min-h-screen w-full max-w-md items-center justify-center px-4 py-6 sm:max-w-lg">
        <CameraScanner />
      </main>
      <Toaster position="top-center" />
    </div>
  );
}
