"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sleep } from "@/lib/utils";
import { DEFAULT_COUNTDOWN, DEFAULT_PHOTO_COUNT } from "@/utils/session";
import {
  LIVE_DURATION_MS,
  LIVE_FRAME_INTERVAL_MS,
  MAX_LIVE_FRAMES,
} from "@/utils/liveBooth";

export type SessionPhase = "setup" | "running" | "complete";

interface UseSessionParams {
  /** Grabs the current frame as a data URL (from useCamera). */
  capture: (mirrored: boolean) => string | null;
  /** Grabs a lightweight JPEG Blob frame for Live Booth recording. */
  captureFrameBlob?: (
    mirrored: boolean,
    canvas?: HTMLCanvasElement,
  ) => Promise<Blob | null>;
  /** Whether captures should be mirrored to match the preview. */
  mirrored: boolean;
  /** Called once the final shot is taken, with the full strip. */
  onComplete: (photos: string[], liveClips: Blob[][]) => void;
  initialPhotoCount?: number;
}

export interface UseSessionResult {
  phase: SessionPhase;
  photoCount: number;
  countdownSeconds: number;
  liveMode: boolean;
  isRecordingLive: boolean;
  /** Zero-based index of the shot currently being taken. */
  currentShot: number;
  /** Live countdown number, or null when not counting. */
  countdownValue: number | null;
  isFlashing: boolean;
  photos: string[];
  liveClips: Blob[][];
  isRunning: boolean;
  setPhotoCount: (count: number) => void;
  setCountdownSeconds: (seconds: number) => void;
  setLiveMode: (enabled: boolean) => void;
  setPhotos: React.Dispatch<React.SetStateAction<string[]>>;
  setLiveClips: React.Dispatch<React.SetStateAction<Blob[][]>>;
  start: () => Promise<void>;
}

/**
 * Drives the automated photobooth capture loop: countdown → flash → capture,
 * repeated for the chosen number of shots with no button presses in between.
 * The camera feed itself is owned by useCamera; this hook only sequences it.
 */
export function useSession({
  capture,
  captureFrameBlob,
  mirrored,
  onComplete,
  initialPhotoCount,
}: UseSessionParams): UseSessionResult {
  const [phase, setPhase] = useState<SessionPhase>("setup");
  const [photoCount, setPhotoCount] = useState(initialPhotoCount ?? DEFAULT_PHOTO_COUNT);
  const [countdownSeconds, setCountdownSeconds] = useState(DEFAULT_COUNTDOWN);
  const [liveMode, setLiveMode] = useState(false);
  const [isRecordingLive, setIsRecordingLive] = useState(false);
  const [currentShot, setCurrentShot] = useState(0);
  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [isFlashing, setIsFlashing] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [liveClips, setLiveClips] = useState<Blob[][]>([]);

  useEffect(() => {
    if (initialPhotoCount !== undefined) {
      setPhotoCount(initialPhotoCount);
    }
  }, [initialPhotoCount]);

  // Reset phase to setup if the user deletes a photo, allowing them to retake
  useEffect(() => {
    if (photos.length < photoCount && phase === "complete") {
      setPhase("setup");
    }
  }, [photos.length, photoCount, phase]);

  const runningRef = useRef(false);
  const cancelledRef = useRef(false);
  const recorderIntervalRef = useRef<number | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stopSlotRecorder = useCallback(() => {
    if (recorderIntervalRef.current !== null) {
      window.clearInterval(recorderIntervalRef.current);
      recorderIntervalRef.current = null;
    }
    setIsRecordingLive(false);
  }, []);

  // Abort the loop and stop any active recorder if the user leaves mid-session.
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      stopSlotRecorder();
    };
  }, [stopSlotRecorder]);

  const start = useCallback(async () => {
    if (runningRef.current) return;
    if (photos.length >= photoCount) return;

    runningRef.current = true;
    cancelledRef.current = false;

    setPhase("running");

    const collected: string[] = [...photos];
    const collectedClips: Blob[][] = [...liveClips];
    const preCaptureSeconds = Math.ceil(LIVE_DURATION_MS / 1000);

    for (let shot = collected.length; shot < photoCount; shot++) {
      if (cancelledRef.current) return;
      setCurrentShot(shot);

      const slotFrames: Blob[] = [];
      let isCapturingFrame = false;

      const beginSlotRecorder = () => {
        if (!liveMode || !captureFrameBlob || recorderIntervalRef.current !== null) return;
        if (!scratchCanvasRef.current && typeof document !== "undefined") {
          scratchCanvasRef.current = document.createElement("canvas");
        }
        setIsRecordingLive(true);

        const grabFrame = () => {
          if (isCapturingFrame || cancelledRef.current) return;
          isCapturingFrame = true;
          void captureFrameBlob(mirrored, scratchCanvasRef.current ?? undefined)
            .then((blob) => {
              if (blob && !cancelledRef.current) {
                if (slotFrames.length >= MAX_LIVE_FRAMES) {
                  slotFrames.shift();
                }
                slotFrames.push(blob);
              }
            })
            .finally(() => {
              isCapturingFrame = false;
            });
        };

        grabFrame();
        recorderIntervalRef.current = window.setInterval(grabFrame, LIVE_FRAME_INTERVAL_MS);
      };

      // Countdown (if "Off" in Live mode, still run a 3s pre-capture window).
      const effectiveCountdown =
        countdownSeconds > 0 ? countdownSeconds : liveMode ? preCaptureSeconds : 0;

      if (effectiveCountdown > 0) {
        for (let n = effectiveCountdown; n >= 1; n--) {
          if (cancelledRef.current) {
            stopSlotRecorder();
            return;
          }
          if (liveMode && n <= preCaptureSeconds) {
            beginSlotRecorder();
          }
          setCountdownValue(n);
          await sleep(1000);
        }
        setCountdownValue(null);
      }

      stopSlotRecorder();
      if (cancelledRef.current) return;

      // Flash + capture.
      setIsFlashing(true);
      const shotData = capture(mirrored);
      await sleep(220);
      setIsFlashing(false);

      if (shotData) {
        collected.push(shotData);
        setPhotos([...collected]);
        if (liveMode) {
          collectedClips[shot] = slotFrames;
          setLiveClips([...collectedClips]);
        }
      }

      // Let the new photo settle into the strip before the next shot.
      await sleep(700);
    }

    if (cancelledRef.current) return;
    runningRef.current = false;
    setPhase("complete");
  }, [
    photoCount,
    countdownSeconds,
    liveMode,
    capture,
    captureFrameBlob,
    mirrored,
    photos,
    liveClips,
    stopSlotRecorder,
  ]);

  // Keep onComplete referenced to avoid unused prop lints if callers pass it.
  void onComplete;

  return {
    phase,
    photoCount,
    countdownSeconds,
    liveMode,
    isRecordingLive,
    currentShot,
    countdownValue,
    isFlashing,
    photos,
    liveClips,
    isRunning: phase === "running",
    setPhotoCount,
    setCountdownSeconds,
    setLiveMode,
    setPhotos,
    setLiveClips,
    start,
  };
}
