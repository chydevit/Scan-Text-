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
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Settings,
  Eye,
  EyeOff,
  Activity,
  AlertTriangle,
  ChevronRight,
  Download,
  Volume2,
  RotateCw,
  Sliders,
  Clock,
  Heart,
  Plus,
  X,
  Mic,
  MicOff,
  Radio,
  FileAudio,
} from 'lucide-react';
import { toast } from 'sonner';

const env = import.meta.env as ImportMeta['env'] & Record<string, string | undefined>;
const DEFAULT_GEMINI_API_KEY = env.VITE_GEMINI_API_KEY ?? env.GEMINI_API_KEY ?? '';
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

const EXTRACTION_STEPS = [
  'Establishing connection to Gemini intelligence node...',
  'Analyzing incoming payload visual or acoustic metrics...',
  'Running Gemini neural multimodal transcription...',
  'Extracting active ingredients and safety warnings...',
  'Finalizing structured medical report...',
];

export function CameraScanner() {
  // API Key State
  const [apiKey, setApiKey] = useState<string>(() => {
    return localStorage.getItem('gemini-api-key') || DEFAULT_GEMINI_API_KEY;
  });
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [tempKey, setTempKey] = useState(apiKey);
  const [showKeyText, setShowKeyText] = useState(false);

  // Input Type Mode (image vs voice)
  const [inputMode, setInputMode] = useState<'image' | 'voice'>('image');

  // Core state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [medicineLabel, setMedicineLabel] = useState('');
  const [extractedText, setExtractedText] = useState('');
  const [scanDetails, setScanDetails] = useState<ScanDetails>(emptyDetails);
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionStep, setExtractionStep] = useState(0);
  const [cameraError, setCameraError] = useState('');
  const [extractError, setExtractError] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);

  // Live audio recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Image editing/preprocessing sliders
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [grayscale, setGrayscale] = useState(0);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [showImageAdjustments, setShowImageAdjustments] = useState(false);

  // Drug Interaction Checker state
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [isCheckingInteractions, setIsCheckingInteractions] = useState(false);
  const [interactionResult, setInteractionResult] = useState<{
    hasInteraction: boolean;
    severity: 'High' | 'Medium' | 'Low' | 'None';
    summary: string;
    details: string;
  } | null>(null);
  const [showInteractionModal, setShowInteractionModal] = useState(false);

  // Daily Intake Tracker schedule
  const [dosingSchedule, setDosingSchedule] = useState<{ id: string; time: string; taken: boolean }[]>([
    { id: '1', time: '08:00 AM', taken: false },
    { id: '2', time: '02:00 PM', taken: false },
    { id: '3', time: '08:00 PM', taken: false },
  ]);
  const [newTime, setNewTime] = useState('');
  
  // UI navigation
  const [activeTab, setActiveTab] = useState<'details' | 'raw' | 'history'>('details');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startingCameraRef = useRef(false);

  // Stop camera stream cleanly
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  }, []);

  // Camera node callback ref to fix mounting mount stream bind bug
  const videoRefCallback = useCallback((node: HTMLVideoElement | null) => {
    if (node) {
      videoRef.current = node;
      if (streamRef.current) {
        node.srcObject = streamRef.current;
        node.play().catch((err) => console.warn('Video play error:', err));
      }
    }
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

  // Reset image preprocessing adjustments
  const resetImageFilters = () => {
    setBrightness(100);
    setContrast(100);
    setGrayscale(0);
    setRotation(0);
  };

  // Start the camera feed
  const startCamera = async () => {
    if (startingCameraRef.current || streamRef.current) return;
    try {
      startingCameraRef.current = true;
      setCameraError('');
      setCapturedImage(null);
      resetImageFilters();
      
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera API is not supported in this browser.');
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

      streamRef.current = stream;
      setIsCameraActive(true);
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (error) {
      const message =
        error instanceof DOMException
          ? error.name === 'NotAllowedError'
            ? 'Camera permission denied. Please allow access in browser settings.'
            : error.name === 'NotFoundError'
              ? 'No camera hardware found on this device.'
              : error.name === 'NotReadableError'
                ? 'Camera already in use by another application.'
                : 'Camera failed to initialize.'
          : 'Camera unavailable.';
      setCameraError(message);
      setIsCameraActive(false);
    } finally {
      startingCameraRef.current = false;
    }
  };

  // Helper to draw CSS filters and rotation onto a Canvas and output adjusted image Base64
  const getProcessedImageData = async (imgSrc: string): Promise<string> => {
    if (brightness === 100 && contrast === 100 && grayscale === 0 && rotation === 0) {
      return imgSrc;
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.src = imgSrc;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(imgSrc);
          return;
        }

        const is90or270 = rotation === 90 || rotation === 270;
        canvas.width = is90or270 ? img.height : img.width;
        canvas.height = is90or270 ? img.width : img.height;

        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((rotation * Math.PI) / 180);

        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) grayscale(${grayscale}%)`;
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = () => resolve(imgSrc);
    });
  };

  // Text extraction from Image
  const extractTextFromImage = useCallback(async (dataUrl: string, copyAfterExtract = false) => {
    setIsExtracting(true);
    setExtractionStep(0);
    setMedicineLabel('');
    setExtractedText('');
    setScanDetails(emptyDetails);
    setExtractError('');
    setActiveTab('details');

    try {
      if (!apiKey) {
        setShowKeyInput(true);
        throw new Error('Gemini API key is required. Please set it in the Settings panel.');
      }

      // Preprocess image based on sliders
      const processedDataUrl = await getProcessedImageData(dataUrl);

      const ai = new GoogleGenAI({ apiKey: apiKey });
      const match = processedDataUrl.match(/^data:(image\/[a-zA-Z+.-]+);base64,(.+)$/);
      if (!match) throw new Error('Invalid image format.');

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
          image: processedDataUrl,
          details: nextDetails,
        });
        toast.success('Medicine analyzed successfully.');
        if (copyAfterExtract) {
          copyRawText(nextText, 'Scanned text copied to clipboard.');
          setCopiedText(true);
          window.setTimeout(() => setCopiedText(false), 1600);
        }
      } else {
        toast.warning('No legible text detected.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Extraction failed.';
      setExtractError(message);
      toast.error(message.includes('API key') ? 'Missing API Key' : 'Analysis failed. Please try again.');
    } finally {
      setIsExtracting(false);
    }
  }, [apiKey, brightness, contrast, grayscale, rotation, copyRawText, pushHistory]);

  // Multimodal Voice Transcription & Analysis
  const extractTextFromAudio = async (dataUrl: string, mimeType: string) => {
    setIsExtracting(true);
    setExtractionStep(0);
    setMedicineLabel('');
    setExtractedText('');
    setScanDetails(emptyDetails);
    setExtractError('');
    setActiveTab('details');

    try {
      if (!apiKey) {
        setShowKeyInput(true);
        throw new Error('Gemini API key is required. Please set it in the Settings panel.');
      }

      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) throw new Error('Invalid audio data stream.');
      const detectedMime = match[1] || mimeType;

      const ai = new GoogleGenAI({ apiKey: apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          parts: [
            { inlineData: { mimeType: detectedMime, data: match[2] } },
            {
              text:
                'Listen to this medical voice memo or instruction recording. Transcribe it completely. Then extract the medicine name (brand or generic), active strengths, dosage form, usage instructions, and safety warnings. Return strict JSON only with this shape: {"medicineLabel":"","extractedText":"","details":{"strength":"","form":"","usageNotes":"","warnings":""}}. The extractedText property must contain the complete audio transcript.',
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

      const label = nextLabel || 'Audio Dictation Profile';
      setMedicineLabel(label);
      setExtractedText(nextText);
      setScanDetails(nextDetails);
      
      if (nextText) {
        pushHistory({
          medicineLabel: label,
          extractedText: nextText,
          image: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="%2310b981" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>',
          details: nextDetails,
        });
        toast.success('Audio transcribed and structured.');
      } else {
        toast.warning('No speech detected in the audio payload.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio transcription failed.';
      setExtractError(message);
      toast.error(message.includes('API key') ? 'Missing API Key' : 'Speech transcription failed. Please try again.');
    } finally {
      setIsExtracting(false);
    }
  };

  const importImageFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      setCapturedImage(result);
      setExtractError('');
      resetImageFilters();
      stopCamera();
      void extractTextFromImage(result);
    };
    reader.readAsDataURL(file);
  }, [extractTextFromImage, stopCamera]);

  const importAudioFile = (file: File) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      void extractTextFromAudio(result, file.type);
    };
    reader.readAsDataURL(file);
    toast.success('Audio file loaded. Processing transcription...');
  };

  // Live microphone recording controls
  const startRecording = async () => {
    try {
      setCameraError('');
      setExtractError('');
      setMedicineLabel('');
      setExtractedText('');
      setScanDetails(emptyDetails);
      
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/wav' });
        stream.getTracks().forEach((track) => track.stop());

        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = () => {
          const base64 = reader.result as string;
          void extractTextFromAudio(base64, 'audio/wav');
        };
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingDuration(0);
      
      recordingTimerRef.current = setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
      
      toast.success('Mic recording started. Speak details now...');
    } catch (err) {
      console.error(err);
      toast.error('Microphone hardware access denied or unavailable.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      toast.info('Analyzing sound waves...');
    }
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Load history from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) setHistory(JSON.parse(saved) as ScanRecord[]);
    } catch {}
  }, []);

  // Save history to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {}
  }, [history]);

  // Global paste handler & initial camera trigger
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (inputMode !== 'image') return;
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
    
    if (inputMode === 'image') {
      void startCamera();
    } else {
      stopCamera();
    }
    
    window.addEventListener('paste', onPaste);
    return () => {
      stopCamera();
      window.removeEventListener('paste', onPaste);
    };
  }, [inputMode, importImageFile, stopCamera]);

  // Cycle scanning step labels during API execution
  useEffect(() => {
    if (!isExtracting) return;
    const interval = setInterval(() => {
      setExtractionStep((prev) => (prev < EXTRACTION_STEPS.length - 1 ? prev + 1 : prev));
    }, 700);
    return () => clearInterval(interval);
  }, [isExtracting]);

  function capturePhoto() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    const width = video.videoWidth || video.clientWidth || 640;
    const height = video.videoHeight || video.clientHeight || 480;
    canvas.width = width;
    canvas.height = height;
    
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedImage(image);
    stopCamera();
    void extractTextFromImage(image);
  }

  function captureAndCopyPhoto() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    const width = video.videoWidth || video.clientWidth || 640;
    const height = video.videoHeight || video.clientHeight || 480;
    canvas.width = width;
    canvas.height = height;
    
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', 0.9);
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
    resetImageFilters();
    if (inputMode === 'image') {
      void startCamera();
    }
  }

  const triggerCameraStart = () => {
    void startCamera();
  };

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
      toast.error('Direct clipboard access is not supported. Use Cmd/Ctrl+V instead.');
    }
  }

  function loadHistoryItem(item: ScanRecord) {
    setCapturedImage(item.image);
    setMedicineLabel(item.medicineLabel);
    setExtractedText(item.extractedText);
    setScanDetails(item.details);
    setExtractError('');
    stopCamera();
    setActiveTab('details');
    toast.info(`Loaded record: ${item.medicineLabel}`);
  }

  function saveManualKey() {
    const cleanKey = tempKey.trim();
    setApiKey(cleanKey);
    localStorage.setItem('gemini-api-key', cleanKey);
    setShowKeyInput(false);
    toast.success(cleanKey ? 'API Key saved successfully.' : 'API Key cleared.');
  }

  // Text-To-Speech (TTS) Read Aloud Feature
  const speakText = (text: string) => {
    if (!window.speechSynthesis) {
      toast.error('Text-to-speech is not supported in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    if (!text || text === 'Not detected') {
      toast.warning('No text content available to read.');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
    toast.info('Reading clinical detail aloud...');
  };

  // Cross-Medication Interaction Advisor
  const checkDrugInteractions = async () => {
    if (selectedHistoryIds.length < 2) {
      toast.warning('Please select at least 2 medicines from history to check interactions.');
      return;
    }
    setIsCheckingInteractions(true);
    setInteractionResult(null);
    setShowInteractionModal(true);

    try {
      const selectedScans = history.filter((item) => selectedHistoryIds.includes(item.id));
      const names = selectedScans.map((item) => item.medicineLabel);

      const ai = new GoogleGenAI({ apiKey: apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Analyze the following medicines for potential drug interactions: ${names.join(', ')}. 
        Verify if combining these active ingredients causes any adverse side-effects or health hazards.
        Provide a response in strict JSON format matching exactly this structure:
        {
          "hasInteraction": true / false,
          "severity": "High" | "Medium" | "Low" | "None",
          "summary": "One sentence interaction summary",
          "details": "Detailed warning advice about combining these drugs, active chemical conflicts, or dosage cautions."
        }
        Respond with raw JSON only. Do not include markdown code block characters.`,
      });

      const rawText = response.text?.trim() ?? '';
      const cleaned = rawText.replace(/^```json\s*|\s*```$/g, '');
      const parsed = JSON.parse(cleaned) as {
        hasInteraction: boolean;
        severity: 'High' | 'Medium' | 'Low' | 'None';
        summary: string;
        details: string;
      };
      setInteractionResult(parsed);
    } catch (err) {
      console.error(err);
      toast.error('Failed to analyze drug interactions. Verify your API Key.');
      setShowInteractionModal(false);
    } finally {
      setIsCheckingInteractions(false);
    }
  };

  // Toggle selection for history items
  const handleSelectHistoryItem = (id: string) => {
    setSelectedHistoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Add customized intake dosing schedule time
  const addDosingTime = () => {
    if (!newTime.trim()) return;
    setDosingSchedule((prev) => [
      ...prev,
      { id: `${Date.now()}`, time: newTime.trim(), taken: false },
    ]);
    setNewTime('');
    toast.success('Dosing time slot added.');
  };

  // Toggle dose taken status
  const toggleDoseTaken = (id: string) => {
    setDosingSchedule((prev) =>
      prev.map((dose) => (dose.id === id ? { ...dose, taken: !dose.taken } : dose))
    );
  };

  const dosesTaken = dosingSchedule.filter((d) => d.taken).length;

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

  const detailCards = [
    { label: 'Strength / Ingredients', value: scanDetails.strength || 'Not detected', icon: Pill },
    { label: 'Dosage Form', value: scanDetails.form || 'Not detected', icon: Info },
    { label: 'Usage Guidelines', value: scanDetails.usageNotes || 'Not detected', icon: Sparkles },
    { label: 'Safety Warnings', value: scanDetails.warnings || 'Not detected', icon: ShieldAlert },
  ];

  return (
    <div className="w-full flex flex-col gap-6">
      <style>{`
        @keyframes scan-glow {
          0%, 100% { top: 0%; opacity: 0.8; }
          50% { top: 100%; opacity: 0.8; }
        }
        .animate-scan-glow {
          animation: scan-glow 4s ease-in-out infinite;
        }
        @keyframes pulse-ring {
          0% { transform: scale(0.95); opacity: 0.5; }
          50% { transform: scale(1.05); opacity: 0.8; }
          100% { transform: scale(0.95); opacity: 0.5; }
        }
        .animate-pulse-ring {
          animation: pulse-ring 2s infinite ease-in-out;
        }
        @keyframes sound-wave {
          0%, 100% { height: 10px; }
          50% { height: 48px; }
        }
        .sound-bar {
          animation: sound-wave 1.2s ease-in-out infinite;
        }
      `}</style>

      {/* Futuristic Clinical Top Nav Bar */}
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border border-slate-800/80 bg-slate-950/60 backdrop-blur-xl rounded-2xl px-6 py-4 shadow-lg shadow-black/30">
        <div className="flex items-center gap-3">
          <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
            <Activity className="h-5 w-5 text-emerald-400 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono uppercase tracking-[0.2em] text-emerald-400 font-semibold">AURA SYSTEM v2.5</span>
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Clinical OCR Workspace</h1>
          </div>
        </div>

        {/* Global Statistics & Key Settings */}
        <div className="flex flex-wrap items-center gap-3 md:gap-4">
          <div className="hidden sm:flex items-center gap-4 bg-slate-900/60 rounded-xl px-4 py-2 border border-slate-800">
            <div className="text-center border-r border-slate-800 pr-4">
              <div className="text-xs text-slate-400 font-medium">Scans</div>
              <div className="text-sm font-mono font-bold text-white">{history.length}</div>
            </div>
            <div className="text-center pr-4 border-r border-slate-800">
              <div className="text-xs text-slate-400 font-medium">Words</div>
              <div className="text-sm font-mono font-bold text-white">{words}</div>
            </div>
            <div className="text-center">
              <div className="text-xs text-slate-400 font-medium">System Status</div>
              <div className="text-xs font-mono font-bold text-emerald-400 uppercase">ONLINE</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowKeyInput(!showKeyInput)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border font-medium text-sm transition-all duration-200 ${
              apiKey
                ? 'bg-slate-900/60 hover:bg-slate-800 border-slate-800 text-slate-300'
                : 'bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20 text-amber-300 animate-pulse'
            }`}
          >
            <Settings className="h-4 w-4" />
            {apiKey ? 'Settings' : 'Configure API Key'}
          </button>
        </div>
      </header>

      {/* API Key Modal Panel */}
      {showKeyInput && (
        <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-5 shadow-2xl transition-all duration-300">
          <div className="absolute top-0 left-0 w-1.5 h-full bg-emerald-500" />
          <div className="flex flex-col gap-4">
            <div>
              <h3 className="text-base font-semibold text-white">Gemini API Key Configuration</h3>
              <p className="mt-1 text-xs text-slate-400">
                A Gemini API Key is required to run visual analysis. The key is stored locally on this machine and never leaves your browser.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <input
                  type={showKeyText ? 'text' : 'password'}
                  value={tempKey}
                  onChange={(e) => setTempKey(e.target.value)}
                  placeholder="Paste your VITE_GEMINI_API_KEY here..."
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl py-2.5 pl-4 pr-10 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKeyText(!showKeyText)}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-white"
                >
                  {showKeyText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={saveManualKey}
                  className="flex-1 sm:flex-initial bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-slate-950 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all"
                >
                  Save Key
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTempKey(apiKey);
                    setShowKeyInput(false);
                  }}
                  className="bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800 px-4 py-2.5 rounded-xl text-sm"
                >
                  Cancel
                </button>
              </div>
            </div>
            <div className="text-xs text-slate-500">
              Don't have a key? Get one for free at{' '}
              <a
                href="https://aistudio.google.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-400 hover:underline inline-flex items-center gap-0.5"
              >
                Google AI Studio <ChevronRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Main Workbench Grid */}
      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.95fr]">
        
        {/* Left Panel: Viewfinder Console */}
        <section className="flex flex-col gap-4">
          <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl shadow-black/40">
            
            {/* Viewfinder Mode Switch Tabs */}
            <div className="flex border-b border-slate-900 bg-slate-900/10">
              <button
                type="button"
                onClick={() => setInputMode('image')}
                className={`flex-1 py-3 text-xs font-mono uppercase tracking-[0.1em] border-b-2 font-semibold transition-all ${
                  inputMode === 'image'
                    ? 'border-cyan-400 text-cyan-400 bg-cyan-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="flex items-center justify-center gap-1.5">
                  <Camera className="h-3.5 w-3.5" />
                  Medicine Image Scanner
                </span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('voice')}
                className={`flex-1 py-3 text-xs font-mono uppercase tracking-[0.1em] border-b-2 font-semibold transition-all ${
                  inputMode === 'voice'
                    ? 'border-cyan-400 text-cyan-400 bg-cyan-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="flex items-center justify-center gap-1.5">
                  <Mic className="h-3.5 w-3.5" />
                  Voice Memo Dictation
                </span>
              </button>
            </div>

            {/* Viewfinder Content Container */}
            <div
              className={`relative min-h-[520px] aspect-[4/3] flex items-center justify-center transition-all duration-300 ${
                isDragActive ? 'bg-emerald-950/20' : 'bg-slate-900/10'
              }`}
              onDragEnter={(e) => {
                if (inputMode !== 'image') return;
                e.preventDefault();
                setIsDragActive(true);
              }}
              onDragOver={(e) => {
                if (inputMode !== 'image') return;
                e.preventDefault();
                setIsDragActive(true);
              }}
              onDragLeave={(e) => {
                if (inputMode !== 'image') return;
                e.preventDefault();
                setIsDragActive(false);
              }}
              onDrop={(e) => {
                if (inputMode !== 'image') return;
                e.preventDefault();
                setIsDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file?.type.startsWith('image/')) importImageFile(file);
                else toast.error('Please drop a valid image file.');
              }}
            >
              {/* IMAGE MODE VIEWPORT */}
              {inputMode === 'image' && (
                capturedImage ? (
                  <div className="relative w-full h-full flex items-center justify-center p-4">
                    <img
                      src={capturedImage}
                      alt="Captured scan preview"
                      style={{
                        filter: `brightness(${brightness}%) contrast(${contrast}%) grayscale(${grayscale}%)`,
                        transform: `rotate(${rotation}deg)`,
                        transition: 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), filter 0.2s ease',
                      }}
                      className="w-full h-full object-contain max-h-[480px]"
                    />
                    {isExtracting && (
                      <div className="absolute inset-0 bg-emerald-950/20 pointer-events-none">
                        <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_15px_#10b981] animate-scan-glow" />
                      </div>
                    )}
                  </div>
                ) : isCameraActive ? (
                  <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                    <video
                      ref={videoRefCallback}
                      autoPlay
                      muted
                      playsInline
                      className="w-full h-full object-cover min-h-[520px]"
                    />
                    <div className="absolute inset-0 pointer-events-none border-[12px] border-slate-950/40" />
                    
                    {/* Glowing Laser Scan Line animation */}
                    <div className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_#06b6d4] animate-scan-glow" />
                    
                    {/* Viewfinder corner brackets */}
                    <div className="absolute top-6 left-6 w-8 h-8 border-t-2 border-l-2 border-cyan-400/80 rounded-tl-lg" />
                    <div className="absolute top-6 right-6 w-8 h-8 border-t-2 border-r-2 border-cyan-400/80 rounded-tr-lg" />
                    <div className="absolute bottom-6 left-6 w-8 h-8 border-b-2 border-l-2 border-cyan-400/80 rounded-bl-lg" />
                    <div className="absolute bottom-6 right-6 w-8 h-8 border-b-2 border-r-2 border-cyan-400/80 rounded-br-lg" />
                  </div>
                ) : (
                  // Inactive camera / Upload placeholder
                  <div className="flex flex-col items-center justify-center p-8 text-center max-w-md animate-fadeIn">
                    <div className="relative mb-5 flex items-center justify-center w-20 h-20 rounded-full border border-slate-800 bg-slate-900/60 shadow-inner">
                      <Camera className="h-8 w-8 text-slate-400" />
                      <div className="absolute -inset-1 rounded-full border border-dashed border-slate-700/50 animate-spin [animation-duration:10s]" />
                    </div>
                    <h2 className="text-xl font-bold text-white">Scanner Engine Offline</h2>
                    <p className="mt-2.5 text-sm text-slate-400 leading-relaxed">
                      Activate the live camera stream, drop a medicine label photo here, paste from clipboard, or click upload to begin.
                    </p>
                  </div>
                )
              )}

              {/* VOICE MODE VIEWPORT */}
              {inputMode === 'voice' && (
                <div className="flex flex-col items-center justify-center p-8 text-center max-w-md w-full">
                  {isRecording ? (
                    <div className="flex flex-col items-center gap-6">
                      {/* Audio waveform visualization */}
                      <div className="flex items-center gap-1.5 h-16">
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar" style={{ animationDelay: '0.1s' }} />
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar" style={{ animationDelay: '0.4s' }} />
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar" style={{ animationDelay: '0.2s' }} />
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar animate-pulse" style={{ height: '36px' }} />
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar" style={{ animationDelay: '0.5s' }} />
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar" style={{ animationDelay: '0.3s' }} />
                        <div className="w-1.5 bg-emerald-400 rounded-full sound-bar" style={{ animationDelay: '0.6s' }} />
                      </div>
                      
                      <div className="flex flex-col gap-2">
                        <span className="text-2xl font-mono font-bold text-white animate-pulse">
                          {formatDuration(recordingDuration)}
                        </span>
                        <span className="text-xs font-mono tracking-wider text-emerald-400 uppercase font-semibold">
                          RECORDING PATIENT DICTATION
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={stopRecording}
                        className="relative flex items-center justify-center w-20 h-20 rounded-full bg-rose-500 hover:bg-rose-600 transition-all border border-rose-400 shadow-lg shadow-rose-500/25 active:scale-95 group"
                      >
                        <div className="w-6 h-6 bg-white rounded-md group-hover:scale-110 transition-transform" />
                        <div className="absolute -inset-3 rounded-full border border-rose-500/20 animate-pulse-ring" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-5">
                      <div className="relative flex items-center justify-center w-20 h-20 rounded-full border border-slate-800 bg-slate-900/60 shadow-inner">
                        <Mic className="h-8 w-8 text-slate-400" />
                        <div className="absolute -inset-1.5 rounded-full border border-dashed border-slate-700/50 animate-spin [animation-duration:15s]" />
                      </div>

                      <div>
                        <h3 className="text-lg font-bold text-white">Voice Dictation Hub</h3>
                        <p className="mt-2 text-xs text-slate-400 leading-relaxed max-w-xs">
                          Record medication instructions directly via mic or upload an audio file to transcribe and profile prescription warnings.
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3 w-full justify-center">
                        <button
                          type="button"
                          onClick={startRecording}
                          disabled={isExtracting}
                          className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-semibold px-6 py-3 rounded-xl text-sm transition-all shadow-lg shadow-emerald-500/10 active:scale-95 disabled:opacity-50"
                        >
                          <Radio className="h-4 w-4 animate-pulse" />
                          Record Voice Memo
                        </button>
                        
                        <button
                          type="button"
                          onClick={() => audioInputRef.current?.click()}
                          disabled={isExtracting}
                          className="flex items-center justify-center gap-2 bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 px-5 py-3 rounded-xl text-sm transition-all active:scale-95 disabled:opacity-50"
                        >
                          <FileAudio className="h-4 w-4 text-cyan-400" />
                          Upload Audio File
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Viewfinder Top-Bar Overlay for uploading/actions */}
              <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 bg-gradient-to-b from-slate-950/80 to-transparent pointer-events-auto">
                <span className="text-[10px] font-mono uppercase tracking-[0.25em] bg-slate-900 border border-slate-800 px-3 py-1 rounded-full text-slate-300">
                  {inputMode === 'image' ? (isCameraActive ? 'LIVE VIEWPORT' : 'VIEWFINDER') : 'AUDIO HUB'}
                </span>
                
                {inputMode === 'image' && (
                  <div className="flex gap-2">
                    {capturedImage && (
                      <button
                        type="button"
                        onClick={() => setShowImageAdjustments(!showImageAdjustments)}
                        className={`flex items-center gap-1.5 text-xs font-semibold rounded-lg px-3 py-1.5 transition-all border ${
                          showImageAdjustments
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                            : 'bg-slate-900/90 border-slate-800 hover:bg-slate-800 text-white'
                        }`}
                      >
                        <Sliders className="h-3.5 w-3.5" />
                        Adjust Image
                      </button>
                    )}
                    
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1.5 text-xs font-semibold bg-slate-900/90 border border-slate-800 hover:bg-slate-800 hover:border-slate-700 text-white rounded-lg px-3 py-1.5 transition-all active:scale-95"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      Upload Label
                    </button>
                  </div>
                )}
              </div>

              {/* Real-time Loading Panel overlay */}
              {isExtracting && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm px-6">
                  <div className="flex flex-col items-center max-w-sm text-center">
                    <div className="relative flex items-center justify-center w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/20 mb-5">
                      <Loader2 className="h-8 w-8 text-emerald-400 animate-spin" />
                      <div className="absolute -inset-2 rounded-full border border-emerald-500/20 animate-pulse-ring" />
                    </div>
                    <h3 className="text-lg font-bold text-white tracking-wide">Gemini Cognitive Processing</h3>
                    <p className="text-xs text-emerald-400/90 font-mono mt-2 bg-emerald-950/30 border border-emerald-500/10 rounded-lg px-3 py-1 animate-pulse">
                      {EXTRACTION_STEPS[extractionStep]}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* IMAGE PREPROCESSING EDITOR PANEL */}
            {inputMode === 'image' && capturedImage && showImageAdjustments && (
              <div className="bg-slate-900/80 border-t border-slate-800 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-300 font-semibold flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5 text-emerald-400" />
                    IMAGE RECONSTRUCTION PRESETS
                  </span>
                  <button
                    type="button"
                    onClick={resetImageFilters}
                    className="text-[10px] font-mono text-slate-400 hover:text-white uppercase tracking-wider bg-slate-950 px-2 py-0.5 rounded border border-slate-800 transition-colors"
                  >
                    Reset Adjustments
                  </button>
                </div>
                
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                      <span>BRIGHTNESS</span>
                      <span>{brightness}%</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="150"
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-emerald-400 bg-slate-950 border border-slate-800 rounded-lg h-2 cursor-pointer"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                      <span>CONTRAST</span>
                      <span>{contrast}%</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="150"
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full accent-emerald-400 bg-slate-950 border border-slate-800 rounded-lg h-2 cursor-pointer"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                      <span>GRAYSCALE</span>
                      <span>{grayscale}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={grayscale}
                      onChange={(e) => setGrayscale(Number(e.target.value))}
                      className="w-full accent-emerald-400 bg-slate-950 border border-slate-800 rounded-lg h-2 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/40">
                  <button
                    type="button"
                    onClick={() => setRotation((prev) => (prev + 90) % 360)}
                    className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-xl transition-all"
                  >
                    <RotateCw className="h-3.5 w-3.5 text-emerald-400" />
                    Rotate 90°
                  </button>
                  <p className="text-[10px] text-slate-500 italic leading-tight max-w-[240px]">
                    Adjust controls to make labels clearer or rotate crooked scans before analyzing.
                  </p>
                </div>
              </div>
            )}

            {/* Viewfinder Controls Footer */}
            {inputMode === 'image' && (
              <div className="border-t border-slate-900 bg-slate-950/80 p-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={capturedImage ? resetScanner : isCameraActive ? capturePhoto : triggerCameraStart}
                    disabled={isExtracting}
                    className={`flex items-center justify-center gap-2 h-12 rounded-xl text-sm font-semibold active:scale-98 transition-all disabled:opacity-50 ${
                      capturedImage
                        ? 'bg-slate-900 border border-slate-800 text-white hover:bg-slate-800'
                        : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950 shadow-lg shadow-emerald-500/10'
                    }`}
                  >
                    {capturedImage ? <RefreshCcw className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                    {capturedImage ? 'Retake Photo' : isCameraActive ? 'Capture Medicine' : 'Initialize Camera'}
                  </button>

                  <button
                    type="button"
                    onClick={capturedImage ? () => void extractTextFromImage(capturedImage, true) : isCameraActive ? captureAndCopyPhoto : triggerCameraStart}
                    disabled={isExtracting}
                    className="flex items-center justify-center gap-2 h-12 rounded-xl text-sm font-semibold bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 active:scale-98 transition-all disabled:opacity-50"
                  >
                    <Clipboard className="h-4 w-4" />
                    {capturedImage ? 'Analyze & Copy Text' : 'Capture & Copy'}
                  </button>
                </div>

                {/* Viewfinder Auxiliary Actions */}
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-900/60 pt-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={pasteImageFromClipboard}
                      className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-slate-900 transition-colors"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      Paste clipboard
                    </button>
                    {capturedImage && (
                      <button
                        type="button"
                        onClick={resetScanner}
                        className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 px-2.5 py-1.5 rounded-lg hover:bg-rose-950/20 transition-colors"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        Clear Viewfinder
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${isCameraActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-700'}`} />
                    <span className="text-[11px] font-mono uppercase text-slate-400 tracking-wider">
                      {cameraError ? cameraError : isCameraActive ? 'Camera streaming active' : 'Awaiting sensor input'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {inputMode === 'voice' && (
              <div className="border-t border-slate-900 bg-slate-950/80 p-5 text-center flex items-center justify-between text-xs text-slate-400">
                <span className="flex items-center gap-1">
                  <Info className="h-4 w-4 text-cyan-400" />
                  Dictation files can be in MP3, WAV, M4A, or AAC audio formats.
                </span>
                {extractedText && (
                  <button
                    type="button"
                    onClick={resetScanner}
                    className="text-xs text-rose-400 hover:text-rose-300"
                  >
                    Reset Audio Workspace
                  </button>
                )}
              </div>
            )}

          </div>

          {/* Quick Informational Notice */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/40 p-4 flex gap-3 text-slate-400 text-xs">
            <Info className="h-5 w-5 text-cyan-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <span className="text-slate-200 font-semibold">Pro-tip:</span> Tap <span className="text-emerald-400">Voice Memo Dictation</span> to read instructions directly aloud into your device microphone for instant transcription parsing.
            </div>
          </div>
        </section>

        {/* Right Panel: Clinical Details and Analysis Workspace */}
        <section className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-xl shadow-black/40 min-h-[580px] flex flex-col">
            
            {/* Header Tabs Navigation */}
            <div className="flex border-b border-slate-900 bg-slate-900/20">
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className={`flex-1 py-4 text-xs font-mono uppercase tracking-[0.15em] border-b-2 font-semibold transition-all ${
                  activeTab === 'details'
                    ? 'border-emerald-400 text-emerald-400 bg-emerald-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/30'
                }`}
              >
                Clinical Profile
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('raw')}
                className={`flex-1 py-4 text-xs font-mono uppercase tracking-[0.15em] border-b-2 font-semibold transition-all ${
                  activeTab === 'raw'
                    ? 'border-emerald-400 text-emerald-400 bg-emerald-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/30'
                }`}
              >
                Raw Label OCR
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`flex-1 py-4 text-xs font-mono uppercase tracking-[0.15em] border-b-2 font-semibold transition-all ${
                  activeTab === 'history'
                    ? 'border-emerald-400 text-emerald-400 bg-emerald-500/5'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/30'
                }`}
              >
                Local Archive ({history.length})
              </button>
            </div>

            <div className="flex-1 p-5 sm:p-6 flex flex-col justify-between">
              
              {/* TAB 1: Structured Clinical Details */}
              {activeTab === 'details' && (
                <div className="flex-1 flex flex-col gap-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-900 pb-5">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400 flex items-center gap-1.5">
                        Identified Compound / Brand
                        {medicineLabel && (
                          <button
                            type="button"
                            onClick={() => speakText(medicineLabel)}
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                            title="Read Aloud"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </p>
                      <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight mt-1">
                        {medicineLabel || 'Pending Scan Profile'}
                      </h2>
                    </div>
                    {medicineLabel && (
                      <button
                        type="button"
                        onClick={() => copyValue(medicineLabel, setCopiedLabel, 'Medicine name copied.')}
                        className="flex items-center gap-1.5 text-xs bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 px-3.5 py-2 rounded-xl transition-all"
                      >
                        {copiedLabel ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedLabel ? 'Copied' : 'Copy Name'}
                      </button>
                    )}
                  </div>

                  {/* Structured Details Bento Grid */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {detailCards.map(({ label, value, icon: Icon }) => {
                      const isWarning = label === 'Safety Warnings' && value !== 'Not detected' && value.trim().length > 0;
                      return (
                        <div
                          key={label}
                          className={`rounded-2xl p-4 border transition-all duration-300 flex flex-col justify-between ${
                            isWarning
                              ? 'bg-rose-500/5 border-rose-500/20 shadow-[inset_0_1px_0_rgba(239,68,68,0.05)]'
                              : 'bg-slate-900/40 border-slate-900 shadow-inner'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between text-xs font-mono uppercase tracking-wider text-slate-400">
                              <span className="flex items-center gap-2">
                                <Icon className={`h-4 w-4 ${isWarning ? 'text-rose-400 animate-pulse' : 'text-emerald-400'}`} />
                                <span>{label}</span>
                              </span>
                              
                              {value && value !== 'Not detected' && (
                                <button
                                  type="button"
                                  onClick={() => speakText(`${label}: ${value}`)}
                                  className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-slate-300 transition-colors"
                                  title="Read Aloud"
                                >
                                  <Volume2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                            <p className="mt-3 text-sm leading-relaxed text-slate-200 whitespace-pre-line font-sans">
                              {value}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  
                  {/* Daily intake dosing compliance timetable tracker */}
                  <div className="rounded-2xl border border-slate-900 bg-slate-950 p-4 shadow-inner flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-slate-300 font-semibold flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-emerald-400" />
                        DAILY DOSE TIMELINE TRACKER
                      </span>
                      <span className="text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                        {dosesTaken} of {dosingSchedule.length} Taken
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      {dosingSchedule.map((dose) => (
                        <button
                          key={dose.id}
                          type="button"
                          onClick={() => toggleDoseTaken(dose.id)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-mono transition-all duration-200 ${
                            dose.taken
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <div className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-all ${
                            dose.taken ? 'border-emerald-400 bg-emerald-400 text-slate-950' : 'border-slate-700 bg-slate-950'
                          }`}>
                            {dose.taken && <Check className="h-2 w-2 stroke-[3]" />}
                          </div>
                          <span>{dose.time}</span>
                          
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDosingSchedule((prev) => prev.filter((d) => d.id !== dose.id));
                              toast.info('Time slot removed.');
                            }}
                            className="ml-1 text-slate-500 hover:text-rose-400"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </button>
                      ))}

                      {/* Add intake time selector slot */}
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="e.g. 09:00 AM"
                          value={newTime}
                          onChange={(e) => setNewTime(e.target.value)}
                          className="bg-slate-900/60 border border-slate-800 text-[11px] font-mono text-slate-100 rounded-lg px-2.5 py-1.5 w-24 outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={addDosingTime}
                          className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 transition-colors"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                  
                  {extractError && (
                    <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4 flex gap-3 text-xs text-rose-300 items-start">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400 animate-bounce" />
                      <div>
                        <span className="font-semibold">Analysis Error:</span> {extractError}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Editable Raw OCR Output */}
              {activeTab === 'raw' && (
                <div className="flex-1 flex flex-col gap-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-900">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">Extracted Text</p>
                      <h3 className="text-base font-bold text-white mt-1">Raw OCR Output Console</h3>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!extractedText || isExtracting}
                        onClick={() => copyValue(extractedText, setCopiedText, 'Raw label text copied.')}
                        className="flex items-center gap-1 text-xs bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 px-3 py-2 rounded-xl transition-all disabled:opacity-50"
                      >
                        {copiedText ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Clipboard className="h-3.5 w-3.5" />}
                        {copiedText ? 'Copied' : 'Copy Text'}
                      </button>
                      
                      <button
                        type="button"
                        disabled={!extractedText}
                        onClick={() => download(extractedText, `${medicineLabel || 'scan-result'}.txt`, 'text/plain;charset=utf-8')}
                        className="flex items-center gap-1 text-xs bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 px-3 py-2 rounded-xl transition-all disabled:opacity-50"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        TXT
                      </button>

                      <button
                        type="button"
                        disabled={!extractedText}
                        onClick={() => download(JSON.stringify({ medicineLabel, extractedText, details: scanDetails }, null, 2), `${medicineLabel || 'scan-result'}.json`, 'application/json;charset=utf-8')}
                        className="flex items-center gap-1 text-xs bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 px-3 py-2 rounded-xl transition-all disabled:opacity-50"
                      >
                        <FileJson className="h-3.5 w-3.5" />
                        JSON
                      </button>

                      <button
                        type="button"
                        disabled={!extractedText}
                        onClick={() => {
                          setMedicineLabel('');
                          setExtractedText('');
                          setScanDetails(emptyDetails);
                          setExtractError('');
                          toast.info('Workspace cleared.');
                        }}
                        className="flex items-center gap-1 text-xs bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 px-3 py-2 rounded-xl transition-all disabled:opacity-50"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="relative flex-1 min-h-[260px] flex flex-col">
                    <textarea
                      value={extractedText}
                      onChange={(e) => setExtractedText(e.target.value)}
                      disabled={isExtracting}
                      placeholder={isExtracting ? 'Analyzing content details...' : 'Transcribed words or scanned characters will appear here. Content can be edited before exporting.'}
                      className="flex-1 w-full p-4 rounded-2xl bg-slate-900/50 border border-slate-900 text-slate-200 placeholder-slate-600 font-mono text-xs leading-relaxed outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 resize-none min-h-[260px]"
                    />
                    {isExtracting && (
                      <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center rounded-2xl">
                        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 px-4 py-2.5 rounded-xl text-xs text-white">
                          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                          Processing multimodal payload...
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Character stats bar */}
                  <div className="flex justify-between text-[10px] font-mono text-slate-500">
                    <span>CHARS: {characters}</span>
                    <span>WORDS: {words}</span>
                    <span>LINES: {lines}</span>
                  </div>
                </div>
              )}

              {/* TAB 3: Local Scan History / Archive */}
              {activeTab === 'history' && (
                <div className="flex-1 flex flex-col gap-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-900">
                    <div>
                      <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">Archives</p>
                      <h3 className="text-base font-bold text-white mt-1">Scan History Registry</h3>
                    </div>
                    
                    <div className="flex gap-2">
                      {selectedHistoryIds.length >= 2 && (
                        <button
                          type="button"
                          onClick={checkDrugInteractions}
                          className="flex items-center gap-1.5 text-xs text-slate-950 font-bold bg-emerald-400 hover:bg-emerald-500 px-3.5 py-2 rounded-xl transition-all shadow-md shadow-emerald-400/10 active:scale-95 animate-pulse"
                        >
                          <Activity className="h-3.5 w-3.5" />
                          Check Interactions ({selectedHistoryIds.length})
                        </button>
                      )}
                      
                      <button
                        type="button"
                        disabled={!history.length}
                        onClick={() => {
                          setHistory([]);
                          setSelectedHistoryIds([]);
                          toast.info('Local history cleared.');
                        }}
                        className="flex items-center gap-1.5 text-xs text-rose-400 bg-rose-500/5 border border-rose-500/10 hover:bg-rose-500/10 px-3 py-2 rounded-xl transition-all disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear
                      </button>
                    </div>
                  </div>

                  {history.length ? (
                    <div className="flex-1 overflow-y-auto max-h-[420px] flex flex-col gap-3 pr-1">
                      <div className="bg-slate-900/40 rounded-xl px-3 py-2 border border-slate-800/80 text-[10px] font-sans text-slate-400 flex items-center gap-1.5">
                        <Info className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        Check boxes on 2 or more medicines to perform a drug-drug chemical interaction test.
                      </div>
                      
                      {history.map((item) => {
                        const isSelected = selectedHistoryIds.includes(item.id);
                        return (
                          <div
                            key={item.id}
                            className={`flex items-center gap-3.5 bg-slate-900/30 border rounded-2xl p-3.5 transition-all duration-200 group ${
                              isSelected ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-slate-900 hover:border-slate-800 hover:bg-slate-900/60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleSelectHistoryItem(item.id)}
                              className="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-500 border-slate-800 bg-slate-950 cursor-pointer accent-emerald-400"
                            />
                            
                            <img
                              src={item.image}
                              alt={item.medicineLabel}
                              className="h-14 w-14 rounded-xl object-cover border border-slate-800 bg-slate-900 flex-shrink-0"
                            />
                            
                            <button
                              type="button"
                              onClick={() => loadHistoryItem(item)}
                              className="flex-1 min-w-0 text-left outline-none"
                            >
                              <h4 className="text-sm font-semibold text-white truncate group-hover:text-emerald-400 transition-colors">
                                {item.medicineLabel}
                              </h4>
                              <p className="text-xs text-slate-400 truncate mt-1">
                                {item.extractedText || 'No characters found'}
                              </p>
                              <time className="block text-[10px] font-mono text-slate-500 mt-2">
                                {new Date(item.createdAt).toLocaleString()}
                              </time>
                            </button>

                            <button
                              type="button"
                              onClick={() => setHistory((current) => current.filter((entry) => entry.id !== item.id))}
                              className="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/5 border border-transparent hover:border-rose-500/10 transition-all shrink-0"
                              title={`Delete ${item.medicineLabel}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 border border-dashed border-slate-800 rounded-2xl bg-slate-900/10 text-center">
                      <div className="w-12 h-12 rounded-full border border-slate-800 bg-slate-900/50 flex items-center justify-center mb-4">
                        <History className="h-5 w-5 text-slate-500" />
                      </div>
                      <h4 className="text-sm font-semibold text-slate-300">Archive Log Empty</h4>
                      <p className="text-xs text-slate-500 max-w-xs mt-1.5 leading-relaxed">
                        Scan details of analyzed medicine packaging are stored locally on your device for quick catalog reviews.
                      </p>
                    </div>
                  )}
                </div>
              )}

            </div>
            
            {/* Medical Disclaimer Footer */}
            <div className="border-t border-slate-900 bg-slate-950/80 p-4 text-center text-[10px] text-slate-500 tracking-wide font-sans">
              DISCLAIMER: Analysis is generated by AI models and may contain inaccuracies. Verify prescriptions with a licensed pharmacist.
            </div>

          </div>
        </section>

      </div>

      {/* DRUG INTERACTIONS MODAL OVERLAY */}
      {showInteractionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4">
          <div className="w-full max-w-xl rounded-3xl border border-slate-800 bg-slate-950 overflow-hidden shadow-2xl relative flex flex-col max-h-[90vh]">
            <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-500" />
            
            <header className="p-6 border-b border-slate-900 flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <Activity className="h-5 w-5 text-emerald-400 animate-pulse" />
                <h3 className="text-lg font-bold text-white">Cross-Medication Interaction Advisor</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInteractionModal(false)}
                className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="p-6 flex-1 overflow-y-auto flex flex-col gap-5">
              {isCheckingInteractions ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <Loader2 className="h-10 w-10 text-emerald-400 animate-spin mb-4" />
                  <p className="text-sm text-slate-300 font-mono">Running chemical compatibility check...</p>
                  <p className="text-xs text-slate-500 mt-2">Gemini is analyzing compound warnings and side effects.</p>
                </div>
              ) : interactionResult ? (
                <div className="flex flex-col gap-4">
                  {/* Interaction Alert Banner */}
                  <div className={`rounded-2xl p-4 border flex gap-3.5 items-start ${
                    interactionResult.severity === 'High'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                      : interactionResult.severity === 'Medium'
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                        : interactionResult.severity === 'Low'
                          ? 'bg-yellow-500/10 border-yellow-500/30 text-yellow-200'
                          : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  }`}>
                    <ShieldAlert className={`h-6 w-6 shrink-0 ${
                      interactionResult.severity === 'High'
                        ? 'text-rose-400 animate-ping'
                        : interactionResult.severity === 'Medium'
                          ? 'text-amber-400 animate-pulse'
                          : 'text-emerald-400'
                    }`} />
                    
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono uppercase tracking-wider font-semibold">
                          Interaction Detected: {interactionResult.hasInteraction ? 'YES' : 'NO'}
                        </span>
                        <span className="text-xs font-mono uppercase font-bold bg-slate-900/60 px-2 py-0.5 rounded border border-slate-800">
                          {interactionResult.severity} Risk
                        </span>
                      </div>
                      <p className="text-sm font-semibold mt-2 leading-relaxed">
                        {interactionResult.summary}
                      </p>
                    </div>
                  </div>

                  {/* Interaction Details */}
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-mono uppercase text-slate-400 tracking-wider">Clinical Advisory Details</span>
                    <div className="bg-slate-900/50 border border-slate-900 rounded-2xl p-4 text-sm text-slate-200 leading-relaxed whitespace-pre-line font-sans">
                      {interactionResult.details}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-6 text-slate-500 text-xs">
                  An error occurred. Check your connection or API key.
                </div>
              )}
            </div>

            <footer className="p-4 border-t border-slate-900 bg-slate-900/20 text-center text-[10px] text-slate-500 tracking-wide font-sans">
              ADVISORY: Multi-drug cross checking is powered by AI and does not replace medical consultation.
            </footer>
          </div>
        </div>
      )}

      <canvas ref={canvasRef} className="hidden" />
      
      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) importImageFile(file);
          e.target.value = '';
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) importAudioFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
