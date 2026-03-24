import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import {
  Camera,
  Check,
  Clipboard,
  ClipboardPaste,
  Copy,
  Eraser,
  FileJson,
  FileText,
  History,
  ImagePlus,
  Info,
  Loader2,
  Pill,
  RefreshCcw,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Textarea } from './ui/textarea';

const env = import.meta.env as ImportMeta['env'] & Record<string, string | undefined>;
const GEMINI_API_KEY = env.VITE_GEMINI_API_KEY ?? env.GEMINI_API_KEY;
const HISTORY_KEY = 'camera-text-scanner-history';

type ScanDetails = { strength: string; form: string; usageNotes: string; warnings: string };
type ScanRecord = {
  id: string;
  medicineLabel: string;
  extractedText: string;
  image: string;
  createdAt: string;
  details: ScanDetails;
};

const emptyDetails: ScanDetails = { strength: '', form: '', usageNotes: '', warnings: '' };

export function CameraScanner() {
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [medicineLabel, setMedicineLabel] = useState('');
  const [extractedText, setExtractedText] = useState('');
  const [scanDetails, setScanDetails] = useState<ScanDetails>(emptyDetails);
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [extractError, setExtractError] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startingCameraRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  }, []);

  const pushHistory = useCallback((record: Omit<ScanRecord, 'id' | 'createdAt'>) => {
    setHistory((current) => [
      {
        id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
        createdAt: new Date().toISOString(),
        ...record,
      },
      ...current,
    ].slice(0, 8));
  }, []);

  const copyRawText = useCallback((value: string, message: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value).then(() => {
      toast.success(message);
    });
  }, []);

  const extractTextFromImage = useCallback(async (dataUrl: string, copyAfterExtract = false) => {
    setIsExtracting(true);
    setMedicineLabel('');
    setExtractedText('');
    setScanDetails(emptyDetails);
    setExtractError('');

    try {
      if (!GEMINI_API_KEY) {
        throw new Error('Missing Gemini API key. Set VITE_GEMINI_API_KEY or GEMINI_API_KEY.');
      }

      const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
      const match = dataUrl.match(/^data:(image\/[a-zA-Z+.-]+);base64,(.+)$/);
      if (!match) throw new Error('Invalid image data.');

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          parts: [
            { inlineData: { mimeType: match[1], data: match[2] } },
            {
              text:
                'Read this medicine package image and return strict JSON only with this shape: {"medicineLabel":"","extractedText":"","details":{"strength":"","form":"","usageNotes":"","warnings":""}}. extractedText must contain all visible text with line breaks where possible. details values must be short summaries if visible, else empty strings.',
            },
          ],
        },
      });

      const rawText = response.text?.trim() ?? '';
      let nextLabel = '';
      let nextText = rawText;
      let nextDetails = emptyDetails;

      try {
        const cleaned = rawText.replace(/^```json\s*|\s*```$/g, '');
        const parsed = JSON.parse(cleaned) as {
          medicineLabel?: string;
          extractedText?: string;
          details?: Partial<ScanDetails>;
        };
        nextLabel = parsed.medicineLabel?.trim() ?? '';
        nextText = parsed.extractedText?.trim() ?? '';
        nextDetails = {
          strength: parsed.details?.strength?.trim() ?? '',
          form: parsed.details?.form?.trim() ?? '',
          usageNotes: parsed.details?.usageNotes?.trim() ?? '',
          warnings: parsed.details?.warnings?.trim() ?? '',
        };
      } catch {
        nextText = rawText;
      }

      setMedicineLabel(nextLabel);
      setExtractedText(nextText);
      setScanDetails(nextDetails);
      if (nextText) {
        pushHistory({
          medicineLabel: nextLabel || 'Untitled scan',
          extractedText: nextText,
          image: dataUrl,
          details: nextDetails,
        });
        toast.success('Text extracted successfully.');
        if (copyAfterExtract) {
          copyRawText(nextText, 'Scanned text copied to clipboard.');
          setCopiedText(true);
          window.setTimeout(() => setCopiedText(false), 1600);
        }
      } else {
        toast.warning('No text found in the image.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Extraction failed.';
      setExtractError(message);
      toast.error('Failed to extract text. Please try again.');
    } finally {
      setIsExtracting(false);
    }
  }, [copyRawText, pushHistory]);

  const importImageFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      setCapturedImage(result);
      setExtractError('');
      stopCamera();
      void extractTextFromImage(result);
    };
    reader.readAsDataURL(file);
  }, [extractTextFromImage, stopCamera]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) setHistory(JSON.parse(saved) as ScanRecord[]);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {}
  }, [history]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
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
    void startCamera();
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [importImageFile]);

  async function startCamera() {
    if (startingCameraRef.current || streamRef.current) return;
    try {
      startingCameraRef.current = true;
      setCameraError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera API unavailable.');
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      streamRef.current = stream;
      setIsCameraActive(true);
    } catch (error) {
      const message =
        error instanceof DOMException
          ? error.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow access in the browser and try again.'
            : error.name === 'NotFoundError'
              ? 'No camera device was found on this device.'
              : error.name === 'NotReadableError'
                ? 'The camera is already in use by another app.'
                : 'Camera unavailable. Use upload or paste instead.'
          : 'Camera unavailable. Use upload or paste instead.';
      setCameraError(message);
      setIsCameraActive(false);
    } finally {
      startingCameraRef.current = false;
    }
  }

  function capturePhoto() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.88);
    setCapturedImage(image);
    stopCamera();
    void extractTextFromImage(image);
  }

  function captureAndCopyPhoto() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.88);
    setCapturedImage(image);
    stopCamera();
    void extractTextFromImage(image, true);
  }

  function resetScanner() {
    setCapturedImage(null);
    setMedicineLabel('');
    setExtractedText('');
    setScanDetails(emptyDetails);
    setExtractError('');
    void startCamera();
  }

  function copyValue(value: string, setter: React.Dispatch<React.SetStateAction<boolean>>, message: string) {
    if (!value) return;
    navigator.clipboard.writeText(value).then(() => {
      setter(true);
      toast.success(message);
      window.setTimeout(() => setter(false), 1600);
    });
  }

  async function pasteImageFromClipboard() {
    try {
      if (!navigator.clipboard?.read) throw new Error();
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        importImageFile(new File([blob], 'clipboard-image.png', { type: blob.type }));
        toast.success('Image pasted from clipboard.');
        return;
      }
      toast.error('No image found in clipboard.');
    } catch {
      toast.error('Clipboard image access is not supported here.');
    }
  }

  function loadHistoryItem(item: ScanRecord) {
    setCapturedImage(item.image);
    setMedicineLabel(item.medicineLabel);
    setExtractedText(item.extractedText);
    setScanDetails(item.details);
    setExtractError('');
    stopCamera();
  }

  function download(content: string, name: string, type: string) {
    if (!content) return;
    const dotIndex = name.lastIndexOf('.');
    const base = dotIndex >= 0 ? name.slice(0, dotIndex) : name;
    const extension = dotIndex >= 0 ? name.slice(dotIndex) : '';
    const safeName = `${(base || 'scan-result').replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-+|-+$/g, '') || 'scan-result'}${extension}`;
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.click();
    URL.revokeObjectURL(url);
  }

  const words = extractedText ? extractedText.trim().split(/\s+/).filter(Boolean).length : 0;
  const lines = extractedText ? extractedText.split(/\r?\n/).filter(Boolean).length : 0;
  const characters = extractedText.length;
  const statusText = isExtracting ? 'Reading text from image' : extractError || cameraError || 'Drop, paste, or capture an image';
  const detailCards = [
    { label: 'Strength', value: scanDetails.strength || 'Not detected', icon: Pill },
    { label: 'Form', value: scanDetails.form || 'Not detected', icon: Info },
    { label: 'Usage', value: scanDetails.usageNotes || 'Not detected', icon: Sparkles },
    { label: 'Warnings', value: scanDetails.warnings || 'Not detected', icon: ShieldAlert },
  ];

  return (
    <div className="relative overflow-hidden rounded-[2rem] border border-black/10 bg-white/70 shadow-[0_30px_80px_rgba(120,93,44,0.16)] backdrop-blur-xl">
      <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.55),rgba(255,255,255,0.12))]" />
      <div className="relative flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
        <header className="flex flex-col gap-4 border-b border-black/10 pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/70 px-3 py-1 text-xs uppercase tracking-[0.28em] text-amber-900">
              <ScanLine className="h-3.5 w-3.5" />
              Medicine OCR Workspace
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-950 sm:text-5xl">Modern scanner UI with working tools.</h1>
            <p className="mt-3 max-w-xl text-sm leading-7 text-slate-700 sm:text-base">
              Camera capture, upload, drag and drop, clipboard paste, Gemini OCR, editable results, exports, and local scan history.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <MetricCard label="Words" value={words} />
            <MetricCard label="Lines" value={lines} />
            <MetricCard label="History" value={history.length} />
          </div>
        </header>

        <div className="grid gap-6 xl:grid-cols-[1.2fr_0.95fr]">
          <Card className="overflow-hidden border-black/10 bg-[#101827] text-white">
            <CardContent className="p-0">
              <div
                className={`relative min-h-[560px] overflow-hidden ${isDragActive ? 'ring-4 ring-amber-300/50 ring-inset' : ''}`}
                onDragEnter={(event) => { event.preventDefault(); setIsDragActive(true); }}
                onDragOver={(event) => { event.preventDefault(); setIsDragActive(true); }}
                onDragLeave={(event) => { event.preventDefault(); setIsDragActive(false); }}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDragActive(false);
                  const file = event.dataTransfer.files?.[0];
                  if (file?.type.startsWith('image/')) importImageFile(file);
                  else toast.error('Drop an image file to scan.');
                }}
              >
                {capturedImage ? (
                  <img src={capturedImage} alt="Captured preview" className="h-full w-full object-cover" />
                ) : isCameraActive ? (
                  <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
                ) : (
                  <div className="flex min-h-[560px] flex-col items-center justify-center bg-[radial-gradient(circle_at_top,_rgba(251,191,36,0.12),transparent_28%),linear-gradient(180deg,#111827_0%,#0f172a_100%)] px-8 text-center">
                    <div className="mb-5 rounded-full border border-white/10 bg-white/8 p-5"><Camera className="h-11 w-11 text-amber-200" /></div>
                    <h2 className="text-2xl font-semibold">Ready to scan</h2>
                    <p className="mt-3 max-w-md text-sm leading-7 text-slate-300">Use the live camera, upload an image, drop one here, or paste directly from the clipboard.</p>
                  </div>
                )}

                <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(15,23,42,0.18),rgba(15,23,42,0.06)_32%,rgba(15,23,42,0.5))]" />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-4 sm:px-6">
                  <div className="rounded-full border border-white/15 bg-black/25 px-4 py-2 text-xs uppercase tracking-[0.24em] text-white/80">Live capture area</div>
                  <Button onClick={() => fileInputRef.current?.click()} variant="secondary" className="border-white/15 bg-black/25 text-white hover:bg-black/35">
                    <ImagePlus className="h-4 w-4" />
                    Upload
                  </Button>
                </div>

                <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center px-6">
                  <div className="relative aspect-[0.9] w-full max-w-[320px] rounded-[2rem] border border-amber-300/45 shadow-[0_0_0_999px_rgba(15,23,42,0.34)]">
                    <div className="absolute inset-x-6 top-1/2 h-1 -translate-y-1/2 rounded-full bg-amber-300 shadow-[0_0_22px_rgba(253,224,71,0.95)]" />
                    <ScannerCorner className="left-[-2px] top-[-2px] border-l-[5px] border-t-[5px]" />
                    <ScannerCorner className="right-[-2px] top-[-2px] rotate-90 border-l-[5px] border-t-[5px]" />
                    <ScannerCorner className="bottom-[-2px] left-[-2px] -rotate-90 border-l-[5px] border-t-[5px]" />
                    <ScannerCorner className="bottom-[-2px] right-[-2px] rotate-180 border-l-[5px] border-t-[5px]" />
                  </div>
                </div>

                <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6">
                  <div className="rounded-[1.5rem] border border-white/10 bg-black/30 p-4 backdrop-blur-xl">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Button onClick={capturedImage ? () => void extractTextFromImage(capturedImage) : isCameraActive ? capturePhoto : () => void startCamera()} disabled={isExtracting} className="h-12 rounded-2xl bg-[linear-gradient(90deg,#facc15,#fb923c)] text-slate-950 hover:brightness-105">
                        {isExtracting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                        {isExtracting ? 'Extracting' : capturedImage ? 'Re-scan image' : isCameraActive ? 'Capture frame' : 'Start camera'}
                      </Button>
                      <Button onClick={capturedImage ? () => void extractTextFromImage(capturedImage, true) : isCameraActive ? captureAndCopyPhoto : () => void startCamera()} disabled={isExtracting} variant="secondary" className="h-12 rounded-2xl border-white/10 bg-white/10 text-white hover:bg-white/15">
                        <Copy className="h-4 w-4" />
                        {capturedImage ? 'Scan and copy' : isCameraActive ? 'Capture and copy' : 'Start camera'}
                      </Button>
                      <Button onClick={() => fileInputRef.current?.click()} disabled={isExtracting} variant="secondary" className="h-12 rounded-2xl border-white/10 bg-white/10 text-white hover:bg-white/15">
                        <Upload className="h-4 w-4" />
                        Upload image
                      </Button>
                      <Button onClick={() => void pasteImageFromClipboard()} disabled={isExtracting} variant="secondary" className="h-12 rounded-2xl border-white/10 bg-white/10 text-white hover:bg-white/15 sm:col-span-3">
                        <ClipboardPaste className="h-4 w-4" />
                        Paste image
                      </Button>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2 text-sm text-slate-100">
                      <StatusBadge tone={isExtracting ? 'active' : extractError ? 'error' : 'neutral'} label={statusText} />
                      {capturedImage && <StatusBadge tone="success" label="Image ready" />}
                      {capturedImage && <StatusBadge tone="neutral" label="Use Retake to start over" />}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6">
            <Card className="border-black/10 bg-white/80">
              <CardContent className="space-y-5 p-5 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-[0.28em] text-amber-700">Detected medicine</p>
                    <h2 className="mt-2 text-2xl font-semibold text-slate-950">{medicineLabel || 'No medicine detected yet'}</h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => copyValue(medicineLabel, setCopiedLabel, 'Medicine label copied.')} disabled={!medicineLabel || isExtracting} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                      {copiedLabel ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copiedLabel ? 'Copied' : 'Copy name'}
                    </Button>
                    <Button onClick={capturedImage ? resetScanner : () => void startCamera()} disabled={isExtracting} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                      <RefreshCcw className="h-4 w-4" />
                      {capturedImage ? 'Retake' : 'Start camera'}
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {detailCards.map(({ label, value, icon: Icon }) => (
                    <div key={label} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-600"><Icon className="h-4 w-4 text-amber-700" />{label}</div>
                      <p className="mt-3 text-sm leading-6 text-slate-900">{value}</p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <MetricPanel label="Characters" value={characters} />
                  <MetricPanel label="Words" value={words} />
                  <MetricPanel label="Lines" value={lines} />
                </div>
              </CardContent>
            </Card>

            <Card className="border-black/10 bg-white/80">
              <CardContent className="space-y-4 p-5 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-[0.28em] text-slate-500">Extracted text</p>
                    <h3 className="mt-2 text-xl font-semibold text-slate-950">Editable output</h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => copyValue(extractedText, setCopiedText, 'Text copied to clipboard.')} disabled={!extractedText || isExtracting} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                      {copiedText ? <Check className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}
                      {copiedText ? 'Copied' : 'Copy text'}
                    </Button>
                    <Button onClick={() => download(extractedText, `${medicineLabel || 'scan-result'}.txt`, 'text/plain;charset=utf-8')} disabled={!extractedText} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                      <FileText className="h-4 w-4" />
                      TXT
                    </Button>
                    <Button onClick={() => download(JSON.stringify({ medicineLabel, extractedText, details: scanDetails }, null, 2), `${medicineLabel || 'scan-result'}.json`, 'application/json;charset=utf-8')} disabled={!extractedText} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                      <FileJson className="h-4 w-4" />
                      JSON
                    </Button>
                    <Button onClick={() => { setMedicineLabel(''); setExtractedText(''); setScanDetails(emptyDetails); setExtractError(''); }} disabled={isExtracting} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                      <Eraser className="h-4 w-4" />
                      Clear
                    </Button>
                  </div>
                </div>

                <div className="relative">
                  <Textarea
                    value={extractedText}
                    onChange={(event) => setExtractedText(event.target.value)}
                    placeholder={isExtracting ? 'Extracting text from image...' : 'Scanned text will appear here. You can edit it before copying or exporting.'}
                    className="min-h-[220px] resize-none rounded-2xl border-slate-200 bg-slate-50/80 px-4 py-4 text-sm leading-7 text-slate-900 placeholder:text-slate-400"
                    disabled={isExtracting}
                  />
                  {isExtracting && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-white/70 backdrop-blur-sm">
                      <div className="flex items-center gap-3 rounded-full border border-amber-200 bg-white px-4 py-2 text-sm font-medium text-slate-900">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                        Gemini is reading the package text
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="border-black/10 bg-white/80">
              <CardContent className="space-y-4 p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.28em] text-slate-500">Recent scans</p>
                    <h3 className="mt-2 flex items-center gap-2 text-xl font-semibold text-slate-950"><History className="h-5 w-5 text-amber-700" />Local history</h3>
                  </div>
                  <Button onClick={() => { setHistory([]); toast.success('Scan history cleared.'); }} disabled={!history.length} variant="secondary" className="border-slate-200 bg-white text-slate-900 hover:bg-slate-50">
                    <Trash2 className="h-4 w-4" />
                    Clear history
                  </Button>
                </div>

                {history.length ? (
                  <div className="grid gap-3">
                    {history.map((item) => (
                      <div key={item.id} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50/85 p-3">
                        <img src={item.image} alt={item.medicineLabel} className="h-16 w-16 rounded-xl object-cover" />
                        <button type="button" onClick={() => loadHistoryItem(item)} className="min-w-0 flex-1 text-left">
                          <div className="truncate text-sm font-semibold text-slate-950">{item.medicineLabel}</div>
                          <div className="mt-1 line-clamp-2 text-sm text-slate-600">{item.extractedText || 'No text extracted'}</div>
                          <div className="mt-2 text-xs uppercase tracking-[0.18em] text-slate-400">{new Date(item.createdAt).toLocaleString()}</div>
                        </button>
                        <button type="button" onClick={() => setHistory((current) => current.filter((entry) => entry.id !== item.id))} className="rounded-full border border-slate-200 p-2 text-slate-500 hover:bg-slate-100" aria-label={`Remove ${item.medicineLabel}`}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-sm leading-7 text-slate-600">
                    Successful scans are stored locally in this browser and can be reopened from here.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" />
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) importImageFile(file);
        event.target.value = '';
      }} />
    </div>
  );
}

function ScannerCorner({ className }: { className: string }) {
  return <div className={`absolute h-10 w-10 rounded-sm border-amber-300 shadow-[0_0_20px_rgba(252,211,77,0.45)] ${className}`} />;
}

function MetricCard({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl border border-black/10 bg-white/75 px-4 py-3 text-center"><div className="text-2xl font-semibold text-slate-950">{value}</div><div className="text-xs uppercase tracking-[0.24em] text-slate-500">{label}</div></div>;
}

function MetricPanel({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4"><div className="text-2xl font-semibold text-slate-950">{value}</div><div className="mt-1 text-xs uppercase tracking-[0.22em] text-slate-500">{label}</div></div>;
}

function StatusBadge({ label, tone }: { label: string; tone: 'active' | 'error' | 'success' | 'neutral' }) {
  const styles = {
    active: 'border-amber-300/40 bg-amber-300/15 text-amber-100',
    error: 'border-rose-300/35 bg-rose-400/15 text-rose-100',
    success: 'border-emerald-300/35 bg-emerald-400/15 text-emerald-100',
    neutral: 'border-white/15 bg-white/10 text-slate-100',
  };
  return <div className={`rounded-full border px-3 py-1.5 ${styles[tone]}`}>{label}</div>;
}
