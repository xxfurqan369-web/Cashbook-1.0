import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Video,
  SwitchCamera,
  X,
  Check,
  RotateCcw,
  Upload,
  Square,
  AlertCircle,
} from 'lucide-react';
import {
  MAX_VIDEO_DURATION_SEC,
  compressImageFile,
  formatDurationSec,
  getValidatedVideoDuration,
} from '../lib/media';

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  mode?: 'photo' | 'video' | 'both';
  title?: string;
  initialFacing?: 'user' | 'environment';
  onCapturePhoto?: (dataUrl: string, file: File) => void;
  onCaptureVideo?: (file: File, durationSec: number, previewUrl: string) => void;
}

export function CameraModal({
  open,
  onClose,
  mode = 'both',
  title = 'Camera',
  initialFacing = 'environment',
  onCapturePhoto,
  onCaptureVideo,
}: CameraModalProps) {
  const [activeMode, setActiveMode] = useState<'photo' | 'video'>(
    mode === 'video' ? 'video' : 'photo'
  );
  const [facing, setFacing] = useState<'user' | 'environment'>(initialFacing);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [streamReady, setStreamReady] = useState(false);

  // Photo preview state
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [capturedPhotoFile, setCapturedPhotoFile] = useState<File | null>(null);

  // Video recording state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [capturedVideoFile, setCapturedVideoFile] = useState<File | null>(null);
  const [capturedVideoUrl, setCapturedVideoUrl] = useState<string | null>(null);
  const [capturedVideoDuration, setCapturedVideoDuration] = useState(0);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const fileFallbackRef = useRef<HTMLInputElement | null>(null);

  const stopStream = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    setStreamReady(false);
    setRecording(false);
  }, []);

  const resetPreview = useCallback(() => {
    if (capturedVideoUrl) {
      URL.revokeObjectURL(capturedVideoUrl);
    }
    setCapturedPhotoUrl(null);
    setCapturedPhotoFile(null);
    setCapturedVideoUrl(null);
    setCapturedVideoFile(null);
    setCapturedVideoDuration(0);
    setRecordSec(0);
  }, [capturedVideoUrl]);

  const startCamera = useCallback(
    async (targetFacing: 'user' | 'environment', needAudio: boolean) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera is not supported in this browser. Use Upload instead.');
        return;
      }
      stopStream();
      setStarting(true);
      setError(null);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: targetFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: needAudio,
          });
        } catch (audioErr) {
          if (needAudio) {
            // Fall back to video-only if mic denied or absent
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: targetFacing } },
              audio: false,
            });
          } else {
            throw audioErr;
          }
        }
        streamRef.current = stream;
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          await videoElRef.current.play().catch(() => {});
        }
        setStreamReady(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/denied|permission|notallowed/i.test(msg)) {
          setError('Camera permission was blocked. Allow access in browser settings or choose a file instead.');
        } else if (/notfound|device|no media/i.test(msg)) {
          setError('No camera was detected on this device. Choose a photo or video file instead.');
        } else {
          setError('Could not start camera. You can upload a photo or video directly.');
        }
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }
    setActiveMode(mode === 'video' ? 'video' : 'photo');
    setFacing(initialFacing);
    setError(null);
    return () => {
      stopStream();
    };
  }, [open, mode, initialFacing, stopStream]);

  useEffect(() => {
    if (!open) return;
    if (capturedPhotoUrl || capturedVideoUrl) {
      stopStream();
      return;
    }
    void startCamera(facing, activeMode === 'video');
  }, [open, facing, activeMode, capturedPhotoUrl, capturedVideoUrl, startCamera, stopStream]);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (capturedVideoUrl) URL.revokeObjectURL(capturedVideoUrl);
    };
  }, [capturedVideoUrl]);

  if (!open) return null;

  const handleClose = () => {
    stopStream();
    resetPreview();
    onClose();
  };

  const handleFlip = () => {
    if (recording) return;
    setFacing((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const handleSnapPhoto = async () => {
    const video = videoElRef.current;
    if (!video || !streamReady) return;
    const width = video.videoWidth || 1080;
    const height = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facing === 'user') {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
    );
    if (!blob) return;

    const rawFile = new File([blob], `cashbook_${Date.now()}.jpg`, { type: 'image/jpeg' });
    try {
      const compressed = await compressImageFile(rawFile, 1280, 1280, 420000);
      setCapturedPhotoUrl(compressed);
      setCapturedPhotoFile(rawFile);
      stopStream();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process captured photo.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleToggleRecord = () => {
    if (recording) {
      stopRecording();
      return;
    }
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setError('Video recording is not supported here. Use Upload instead.');
      return;
    }

    chunksRef.current = [];
    const mimeCandidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';

    try {
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const elapsed = Math.max(1, Math.min(MAX_VIDEO_DURATION_SEC, Math.round((Date.now() - startTimeRef.current) / 1000)));
        const file = new File([blob], `cashbook_reel_${Date.now()}.${ext}`, { type: mime.split(';')[0] });
        const preview = URL.createObjectURL(blob);
        setCapturedVideoFile(file);
        setCapturedVideoUrl(preview);
        setCapturedVideoDuration(elapsed);
        stopStream();
      };

      startTimeRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);
      recorderRef.current = recorder;
      recorder.start(250);

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTimeRef.current) / 1000);
        setRecordSec(elapsed);
        if (elapsed >= MAX_VIDEO_DURATION_SEC) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start video recording.');
      setRecording(false);
    }
  };

  const handleConfirm = () => {
    if (capturedPhotoUrl && capturedPhotoFile && onCapturePhoto) {
      onCapturePhoto(capturedPhotoUrl, capturedPhotoFile);
      handleClose();
      return;
    }
    if (capturedVideoFile && capturedVideoUrl && onCaptureVideo) {
      onCaptureVideo(capturedVideoFile, capturedVideoDuration, capturedVideoUrl);
      // Do not revoke preview URL because caller may display it immediately
      setCapturedVideoUrl(null);
      setCapturedVideoFile(null);
      stopStream();
      onClose();
    }
  };

  const handleFileFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (file.type.startsWith('image/') && activeMode === 'photo' && onCapturePhoto) {
      try {
        const dataUrl = await compressImageFile(file, 1280, 1280, 420000);
        setCapturedPhotoUrl(dataUrl);
        setCapturedPhotoFile(file);
        stopStream();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load image.');
      }
      return;
    }

    if (file.type.startsWith('video/') && onCaptureVideo) {
      try {
        const duration = await getValidatedVideoDuration(file);
        const url = URL.createObjectURL(file);
        setCapturedVideoFile(file);
        setCapturedVideoUrl(url);
        setCapturedVideoDuration(duration);
        stopStream();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load video.');
      }
    }
  };

  const hasPreview = Boolean(capturedPhotoUrl || capturedVideoUrl);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-5 bg-black/60 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="cb-chrome-card cb-modal-in relative w-full max-w-lg rounded-[28px] overflow-hidden flex flex-col max-h-[94dvh]">
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/60 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#EEF6FA] to-[#ECF7F5] dark:from-white/10 dark:to-white/5 border border-black/[0.06] dark:border-white/15 flex items-center justify-center text-[#0E8FA8] dark:text-[#63C8DC]">
              {activeMode === 'video' ? <Video className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            </span>
            <div>
              <h3 className="text-[14px] font-bold text-[#181B26] dark:text-[#F2F4FA] leading-tight">
                {title}
              </h3>
              {recording && (
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  Recording {formatDurationSec(recordSec)} / {formatDurationSec(MAX_VIDEO_DURATION_SEC)}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {!hasPreview && (
              <button
                type="button"
                onClick={handleFlip}
                disabled={recording}
                aria-label="Switch camera"
                className="w-9 h-9 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <SwitchCamera className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close camera"
              className="w-9 h-9 rounded-full cb-chrome-btn flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="relative bg-[#11131C] aspect-[3/4] sm:aspect-[4/3] w-full overflow-hidden flex items-center justify-center">
          {capturedPhotoUrl ? (
            <img
              src={capturedPhotoUrl}
              alt="Captured preview"
              className="w-full h-full object-contain bg-black"
            />
          ) : capturedVideoUrl ? (
            <video
              src={capturedVideoUrl}
              controls
              playsInline
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <video
              ref={videoElRef}
              playsInline
              muted
              autoPlay
              className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
            />
          )}

          {recording && (
            <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md text-white force-white text-[12px] font-bold tabular-nums">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              {formatDurationSec(recordSec)}
            </div>
          )}

          {starting && !error && !hasPreview && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white force-white text-sm font-medium">
              Starting camera...
            </div>
          )}

          {error && !hasPreview && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#141722]/95 text-white force-white">
              <span className="w-12 h-12 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-amber-300">
                <AlertCircle className="w-6 h-6" />
              </span>
              <p className="text-[13px] max-w-xs leading-relaxed text-white/90">{error}</p>
              <button
                type="button"
                onClick={() => fileFallbackRef.current?.click()}
                className="px-4 py-2 rounded-xl cb-btn-primary text-[13px] inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Choose from Device
              </button>
            </div>
          )}
        </div>

        {/* Bottom Controls */}
        <div className="px-4 py-4 flex flex-col items-center gap-3 border-t border-white/60 dark:border-white/10">
          {mode === 'both' && !hasPreview && (
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#E8ECF4]/80 dark:bg-white/10 border border-white/70 dark:border-white/10">
              <button
                type="button"
                disabled={recording}
                onClick={() => setActiveMode('photo')}
                className={`px-4 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-all ${
                  activeMode === 'photo'
                    ? 'bg-white dark:bg-white/20 text-[#181B26] dark:text-white shadow-sm'
                    : 'text-[#5C6478] dark:text-[#A6AEC4]'
                }`}
              >
                Photo
              </button>
              <button
                type="button"
                disabled={recording}
                onClick={() => setActiveMode('video')}
                className={`px-4 py-1.5 rounded-full text-[12px] font-semibold cursor-pointer transition-all ${
                  activeMode === 'video'
                    ? 'bg-white dark:bg-white/20 text-[#181B26] dark:text-white shadow-sm'
                    : 'text-[#5C6478] dark:text-[#A6AEC4]'
                }`}
              >
                Video (60s)
              </button>
            </div>
          )}

          {hasPreview ? (
            <div className="w-full flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={resetPreview}
                className="flex-1 py-2.5 rounded-2xl cb-chrome-btn text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Retake
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="flex-1 py-2.5 rounded-2xl cb-btn-primary text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                Use {capturedVideoUrl ? 'Video' : 'Photo'}
              </button>
            </div>
          ) : (
            <div className="w-full flex items-center justify-between px-2">
              <button
                type="button"
                onClick={() => fileFallbackRef.current?.click()}
                className="px-3.5 py-2 rounded-xl cb-chrome-btn text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload
              </button>

              {activeMode === 'photo' ? (
                <button
                  type="button"
                  onClick={handleSnapPhoto}
                  disabled={!streamReady}
                  aria-label="Take photo"
                  className="w-16 h-16 rounded-full p-1 bg-white/90 border border-[#C8D0E4] shadow-[0_8px_24px_rgba(34,42,72,0.18)] flex items-center justify-center cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
                >
                  <span className="w-full h-full rounded-full bg-gradient-to-br from-[#F8F9FC] to-[#DCE2F0] border border-white flex items-center justify-center">
                    <Camera className="w-6 h-6 text-[#5D5FEF]" />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  disabled={!streamReady && !recording}
                  aria-label={recording ? 'Stop recording' : 'Start recording'}
                  className="w-16 h-16 rounded-full p-1 bg-white/90 border border-[#C8D0E4] shadow-[0_8px_24px_rgba(224,79,110,0.28)] flex items-center justify-center cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
                >
                  <span
                    className={`transition-all flex items-center justify-center ${
                      recording
                        ? 'w-7 h-7 rounded-md bg-rose-600'
                        : 'w-full h-full rounded-full bg-gradient-to-br from-rose-500 to-rose-600'
                    }`}
                  >
                    {recording && <Square className="w-3.5 h-3.5 text-white fill-white" />}
                  </span>
                </button>
              )}

              <div className="w-[82px]" aria-hidden="true" />
            </div>
          )}

          <input
            ref={fileFallbackRef}
            type="file"
            accept={activeMode === 'video' ? 'video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp'}
            className="hidden"
            onChange={handleFileFallback}
          />
        </div>
      </div>
    </div>
  );
}
