import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Card, CardContent } from './ui/card';
import {
  ArrowLeft,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  ImagePlus,
  Loader2,
  RefreshCw,
  ScanLine,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { GoogleGenAI } from '@google/genai';

const env = import.meta.env as ImportMeta['env'] & Record<string, string | undefined>;
const GEMINI_API_KEY = env.VITE_GEMINI_API_KEY ?? env.GEMINI_API_KEY;
let hasAutoStartedCamera = false;

export function CameraScanner() {
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [medicineLabel, setMedicineLabel] = useState('');
  const [extractedText, setExtractedText] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isStartingCameraRef = useRef(false);

  function importImageFile(file: File) {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      setCapturedImage(result);
      stopCamera();
      void extractTextFromImage(result);
    };
    reader.readAsDataURL(file);
  }

  const startCamera = async () => {
    if (isStartingCameraRef.current || streamRef.current) return;

    try {
      isStartingCameraRef.current = true;
      setCameraError('');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      streamRef.current = stream;
      setIsCameraActive(true);
    } catch (err) {
      console.error("Error accessing camera:", err);
      setCameraError('Could not access camera. Please allow permissions or use file upload.');
      setIsCameraActive(false);
    } finally {
      isStartingCameraRef.current = false;
    }
  };

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  useEffect(() => {
    if (hasAutoStartedCamera) return;
    hasAutoStartedCamera = true;
    void startCamera();
  }, []);

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        setCapturedImage(dataUrl);
        stopCamera();
        extractTextFromImage(dataUrl);
      }
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    importImageFile(file);
    e.target.value = '';
  };

  const extractTextFromImage = async (dataUrl: string) => {
    setIsExtracting(true);
    setMedicineLabel('');
    setExtractedText('');
    try {
      if (!GEMINI_API_KEY) {
        throw new Error('Missing Gemini API key. Set VITE_GEMINI_API_KEY or GEMINI_API_KEY.');
      }

      const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
      
      const match = dataUrl.match(/^data:(image\/[a-zA-Z+.-]+);base64,(.+)$/);
      if (!match) throw new Error("Invalid image data");
      
      const mimeType = match[1];
      const base64Data = match[2];

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          parts: [
            { inlineData: { data: base64Data, mimeType } },
            { text: 'This image may be a medicine box or medicine label. Read it and return strict JSON only with this shape: {"medicineLabel":"", "extractedText":""}. medicineLabel should be the main medicine name shown on the package, for example "Panadol Extra". extractedText should contain all visible text from the image, preserving line breaks as much as possible. Do not include markdown or extra commentary.' }
          ]
        }
      });

      const rawText = response.text || '';
      let parsedLabel = '';
      let parsedText = rawText.trim();

      try {
        const cleanedJson = rawText.trim().replace(/^```json\s*|\s*```$/g, '');
        const parsed = JSON.parse(cleanedJson) as { medicineLabel?: string; extractedText?: string };
        parsedLabel = parsed.medicineLabel?.trim() ?? '';
        parsedText = parsed.extractedText?.trim() ?? '';
      } catch {
        parsedText = rawText.trim();
      }

      setMedicineLabel(parsedLabel);
      setExtractedText(parsedText);
      if (parsedText) {
        toast.success('Text extracted successfully!');
      } else {
        toast.warning('No text found in the image.');
      }
    } catch (error) {
      console.error("Extraction error:", error);
      toast.error("Failed to extract text. Please try again.");
    } finally {
      setIsExtracting(false);
    }
  };

  const resetScanner = () => {
    setCapturedImage(null);
    setMedicineLabel('');
    setExtractedText('');
    startCamera();
  };

  const copyToClipboard = () => {
    if (!extractedText) return;
    navigator.clipboard.writeText(extractedText).then(() => {
      setCopied(true);
      toast.success('Copied to clipboard!');
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const copyLabelToClipboard = () => {
    if (!medicineLabel) return;
    navigator.clipboard.writeText(medicineLabel).then(() => {
      setCopiedLabel(true);
      toast.success('Medicine label copied!');
      setTimeout(() => setCopiedLabel(false), 2000);
    });
  };

  const pasteImageFromClipboard = useCallback(async () => {
    try {
      if (!navigator.clipboard?.read) {
        toast.error('Clipboard image paste is not supported in this browser.');
        return;
      }

      const clipboardItems = await navigator.clipboard.read();
      for (const clipboardItem of clipboardItems) {
        const imageType = clipboardItem.types.find((type) => type.startsWith('image/'));
        if (!imageType) continue;

        const blob = await clipboardItem.getType(imageType);
        importImageFile(new File([blob], 'pasted-image.png', { type: blob.type }));
        toast.success('Image pasted from clipboard.');
        return;
      }

      toast.error('No image found in clipboard.');
    } catch (error) {
      console.error('Clipboard paste error:', error);
      toast.error('Clipboard access failed. Try Ctrl+V inside the page or use upload.');
    }
  }, [importImageFile]);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (!item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (!file) continue;

        event.preventDefault();
        importImageFile(file);
        toast.success('Image pasted from clipboard.');
        return;
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [importImageFile]);

  const statusMessage = 'Reading text from captured image';
  const showStatusPill = isExtracting;

  return (
    <div className="relative w-full overflow-hidden rounded-[2rem] border border-white/10 bg-[radial-gradient(circle_at_top,_rgba(41,167,255,0.28),_rgba(7,19,29,0.96)_38%,_rgba(1,7,13,1)_100%)] shadow-[0_30px_80px_rgba(0,0,0,0.55)]">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.1),transparent_20%,transparent_70%,rgba(0,0,0,0.45))]" />

      <div className="relative flex min-h-[820px] flex-col px-5 pb-6 pt-5">
        <div className="mb-6 flex items-center justify-between">
          <button
            type="button"
            onClick={capturedImage ? resetScanner : stopCamera}
            className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-black/25 text-white backdrop-blur-md"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="text-center">
            <p className="text-xs uppercase tracking-[0.38em] text-cyan-200/60">Smart Scanner</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white">Scan Text</h1>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-black/25 text-white backdrop-blur-md"
          >
            <ImagePlus className="h-5 w-5" />
          </button>
        </div>

        <div className="relative flex-1 overflow-hidden rounded-[2rem] border border-white/10 bg-black/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          {capturedImage ? (
            <img src={capturedImage} alt="Captured" className="h-full w-full object-cover" />
          ) : isCameraActive ? (
            <video ref={videoRef} autoPlay playsInline className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full min-h-[520px] flex-col items-center justify-center bg-slate-950/80 px-8 text-center text-white/72">
              <div className="mb-6 rounded-full border border-cyan-300/25 bg-cyan-300/8 p-5 shadow-[0_0_30px_rgba(74,221,255,0.1)]">
                <Camera className="h-12 w-12 text-cyan-300/75" />
              </div>
              <p className="max-w-[18rem] text-sm leading-7 text-white/75">
                {cameraError ? 'Camera access is blocked. Start the camera again or upload an image instead.' : 'Camera inactive. Start the camera or upload an image to continue.'}
              </p>
            </div>
          )}

          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.42),rgba(0,0,0,0.08)_32%,rgba(0,0,0,0.48))]" />

          <div className="absolute inset-x-0 top-0 flex justify-center pt-7">
            <div className="h-1.5 w-28 rounded-full bg-white/55" />
          </div>

          <div className="absolute inset-x-0 top-24 flex justify-center px-6">
            <div className="relative mt-10 aspect-[0.82] w-full max-w-[300px] rounded-[1.8rem] border border-cyan-300/35 bg-transparent shadow-[0_0_0_999px_rgba(2,8,15,0.42)]">
              <div className="absolute inset-x-7 top-1/2 h-1 -translate-y-1/2 rounded-full bg-cyan-300 shadow-[0_0_18px_rgba(73,225,255,0.9)]" />
              <ScannerCorner className="left-[-2px] top-[-2px] border-l-[5px] border-t-[5px]" />
              <ScannerCorner className="right-[-2px] top-[-2px] rotate-90 border-l-[5px] border-t-[5px]" />
              <ScannerCorner className="bottom-[-2px] left-[-2px] -rotate-90 border-l-[5px] border-t-[5px]" />
              <ScannerCorner className="bottom-[-2px] right-[-2px] rotate-180 border-l-[5px] border-t-[5px]" />
            </div>
          </div>

          {capturedImage && (
            <div className="absolute right-4 top-20">
              <Button
                onClick={resetScanner}
                variant="secondary"
                size="sm"
                className="border-white/15 bg-black/35 text-white hover:bg-black/55"
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                Retake
              </Button>
            </div>
          )}

          {showStatusPill && (
            <div className="absolute inset-x-0 bottom-32 px-6">
              <div className="mx-auto flex max-w-[320px] items-center justify-center gap-2 rounded-full border border-white/14 bg-black/35 px-4 py-3 text-center text-sm text-cyan-50 backdrop-blur-md shadow-[0_16px_40px_rgba(0,0,0,0.3)]">
                {isExtracting ? <Loader2 className="h-4 w-4 animate-spin text-cyan-300" /> : <ScanLine className="h-4 w-4 text-cyan-300" />}
                <span>{statusMessage}</span>
              </div>
            </div>
          )}

          {cameraError && !capturedImage && !isCameraActive && (
            <div className="absolute inset-x-0 bottom-[8.75rem] px-6">
              <div className="mx-auto max-w-[320px] rounded-2xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-50 backdrop-blur-md shadow-[0_16px_40px_rgba(0,0,0,0.25)]">
                {cameraError}
              </div>
            </div>
          )}

          <div className="absolute inset-x-0 bottom-6 px-6">
            <div className="mx-auto flex max-w-[320px] flex-col gap-3">
              <Button
                onClick={capturedImage ? resetScanner : isCameraActive ? capturePhoto : startCamera}
                disabled={isExtracting}
                className="h-14 rounded-[1.25rem] bg-[linear-gradient(90deg,#18d5ff,#14a5ff)] text-base font-semibold text-slate-950 shadow-[0_16px_35px_rgba(20,165,255,0.45)] hover:brightness-105"
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Extracting Text
                  </>
                ) : capturedImage ? (
                  <>
                    <RefreshCw className="mr-2 h-5 w-5" />
                    Scan Another Image
                  </>
                ) : isCameraActive ? (
                  <>
                    <Camera className="mr-2 h-5 w-5" />
                    Capture Text
                  </>
                ) : (
                  <>
                    <Camera className="mr-2 h-5 w-5" />
                    Start Camera
                  </>
                )}
              </Button>
              <Button
                onClick={() => fileInputRef.current?.click()}
                disabled={isExtracting}
                className="h-12 rounded-[1.1rem] border border-cyan-300/20 bg-black/30 text-cyan-50 hover:bg-black/45"
              >
                <Upload className="mr-2 h-4 w-4" />
                Upload Image Manually
              </Button>
              <Button
                onClick={pasteImageFromClipboard}
                disabled={isExtracting}
                className="h-12 rounded-[1.1rem] border border-cyan-300/20 bg-black/20 text-cyan-50 hover:bg-black/35"
              >
                <ClipboardPaste className="mr-2 h-4 w-4" />
                Paste Image
              </Button>
            </div>
          </div>
        </div>

        <Card className="mt-5 border-white/12 bg-white/8 text-white backdrop-blur-xl">
          <CardContent className="space-y-4 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-200/55">Medicine Label</p>
                <h3 className="mt-1 text-lg font-semibold text-white">Detected Name</h3>
              </div>
              <Button
                onClick={copyLabelToClipboard}
                disabled={!medicineLabel || isExtracting}
                variant={copiedLabel ? 'default' : 'outline'}
                className={
                  copiedLabel
                    ? 'bg-emerald-500 text-white hover:bg-emerald-400'
                    : 'border-white/15 bg-white/6 text-white hover:bg-white/12'
                }
              >
                {copiedLabel ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                {copiedLabel ? 'Copied' : 'Copy'}
              </Button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/25 px-4 py-4">
              <p className="text-base font-semibold text-white">
                {medicineLabel || 'Scan a medicine box or label to detect the medicine name here.'}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-200/55">Extracted Content</p>
                <h3 className="mt-1 text-lg font-semibold text-white">Extracted Text</h3>
              </div>
              <Button
                onClick={copyToClipboard}
                disabled={!extractedText || isExtracting}
                variant={copied ? 'default' : 'outline'}
                className={
                  copied
                    ? 'bg-emerald-500 text-white hover:bg-emerald-400'
                    : 'border-white/15 bg-white/6 text-white hover:bg-white/12'
                }
              >
                {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>

            <div className="relative">
              <Textarea
                value={extractedText}
                onChange={(e) => setExtractedText(e.target.value)}
                placeholder={isExtracting ? 'Extracting text...' : 'Imported text will appear here. You can edit it, copy it, or paste an image into the app with Ctrl+V.'}
                className="min-h-[180px] resize-none border-white/10 bg-black/25 px-4 py-4 text-[15px] leading-6 text-white placeholder:text-white/35"
                disabled={isExtracting}
              />
              {isExtracting && (
                <div className="absolute inset-0 flex items-center justify-center rounded-md bg-slate-950/60 backdrop-blur-sm">
                  <div className="flex flex-col items-center text-cyan-200">
                    <Loader2 className="mb-2 h-8 w-8 animate-spin" />
                    <span className="font-medium">Reading text...</span>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <canvas ref={canvasRef} className="hidden" />
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept="image/*"
        className="hidden"
      />
    </div>
  );
}

function ScannerCorner({ className }: { className: string }) {
  return <div className={`absolute h-10 w-10 rounded-sm border-cyan-300 shadow-[0_0_20px_rgba(74,221,255,0.45)] ${className}`} />;
}
