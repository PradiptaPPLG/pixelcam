"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { FlipHorizontal2, Upload, SwitchCamera } from "lucide-react";
import Container from "@/components/ui/Container";
import { PermissionCard, CameraSelector, CaptureButton, BoomerangModal } from "@/components/camera";
import {
  Countdown,
  LiveCamera,
  PreviewStrip,
  SessionFooter,
} from "@/components/session";
import UploadFlow from "@/components/upload/UploadFlow";
import { useCamera } from "@/hooks/useCamera";
import { useSession } from "@/hooks/useSession";
import { saveSessionPhotos } from "@/utils/session";
import {
  clearLiveClips,
  saveLiveClips,
  saveLiveModeEnabled,
} from "@/utils/liveBooth";
import { cn } from "@/lib/utils";
import {
  getTemplateStateServerSnapshot,
  getTemplateStateSnapshot,
  subscribeTemplateState,
  loadTemplateId,
} from "@/utils/template";
import { getTemplateById } from "@/data/templatesData";

/**
 * Merged Camera + Session experience.
 *
 * Previously the app had two separate pages:
 *  1. /camera  — single test shot → review → continue
 *  2. /session — actual multi-photo session
 *
 * Those have been unified here:  the user lands straight on the
 * full-session view (live camera left, strip slots right, controls
 * bottom) and presses "Start Session" once to begin capturing.
 * The redundant single-shot review step has been removed entirely.
 */
export default function CameraExperience() {
  const {
    videoRef,
    status,
    errorMessage,
    devices,
    activeDeviceId,
    hasMultipleCameras,
    start,
    retry,
    switchCamera,
    selectDevice,
    capture,
    captureFrameBlob,
  } = useCamera();

  const router = useRouter();
  const [mirrored, setMirrored] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [boomerangOpen, setBoomerangOpen] = useState(false);

  const templateId = useSyncExternalStore(
    subscribeTemplateState,
    getTemplateStateSnapshot,
    getTemplateStateServerSnapshot,
  );

  const activeTemplate = templateId ? getTemplateById(templateId) : null;
  const initialPhotoCount = activeTemplate ? activeTemplate.slots.length : undefined;

  const handleComplete = useCallback(
    async (photos: string[], liveClips: Blob[][] = [], isLive: boolean = false) => {
      saveSessionPhotos(photos);
      const hasLiveClips = isLive && liveClips.some((clip) => clip && clip.length > 0);
      saveLiveModeEnabled(hasLiveClips);
      if (hasLiveClips) {
        await saveLiveClips(liveClips);
      } else {
        await clearLiveClips();
      }
      const activeId = loadTemplateId();
      router.push(activeId ? "/film-lab" : "/review");
    },
    [router],
  );

  const session = useSession({
    capture,
    captureFrameBlob,
    mirrored,
    onComplete: (photos, clips) => {
      void handleComplete(photos, clips, true);
    },
    initialPhotoCount,
  });

  // Request camera access on mount.
  useEffect(() => {
    void start();
  }, [start]);

  // Auto-dismiss toasts.
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showPermissionCard =
    status === "denied" || status === "error" || status === "unsupported";
  const isLoadingCamera = status === "idle" || status === "requesting";
  const canStart = status === "ready";
  return (
    <section className="flex-1 bg-[#FAFAFA] dark:bg-[#0D0D0F] py-4 sm:py-6">
      <Container size="xl" className="flex flex-col gap-4 sm:gap-5">
        <header className="flex flex-col items-center text-center">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6B7280] dark:text-[#a1a1aa]">
            Camera Booth
          </span>
          <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#111111] dark:text-[#f4f4f5] leading-tight">
            Take your shot
          </h1>
        </header>

        {showPermissionCard ? (
          <PermissionCard
            denied={status === "denied"}
            message={errorMessage}
            onEnable={retry}
            onRetry={retry}
          />
        ) : (
          <>
            {/* ── Camera + strip side-by-side ───────────────── */}
            <div className="flex flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center lg:gap-6">

              {/* Left Column: Camera and its controls */}
              <div className="flex w-full max-w-3xl flex-col items-center gap-4">
                <LiveCamera
                  videoRef={videoRef}
                  mirrored={mirrored}
                  isFlashing={session.isFlashing}
                  isLoading={isLoadingCamera}
                  isRecordingLive={session.isRecordingLive}
                >
                  <Countdown value={session.countdownValue} />
                </LiveCamera>

                {/* ── Controls (directly attached below the camera) ────────────────── */}
                <div className="flex w-full flex-col items-center gap-2">
                  {session.photos.length === session.photoCount ? (
                    <div className="flex flex-col sm:flex-row items-center justify-center w-full gap-3 my-2">
                      <button
                        type="button"
                        onClick={() => void handleComplete(session.photos, session.liveClips, session.liveMode)}
                        className="inline-flex h-11 sm:h-12 items-center justify-center gap-2 rounded-[14px] bg-[#4F46E5] hover:bg-[#4338CA] active:bg-[#3730A3] px-8 text-sm font-semibold text-white transition-all shadow-[0_4px_12px_rgba(79,70,229,0.2)] hover:shadow-[0_6px_20px_rgba(79,70,229,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 w-full sm:w-auto"
                      >
                        Continue to Edit
                      </button>
                      
                      {session.photos.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setBoomerangOpen(true)}
                          className="inline-flex h-11 sm:h-12 items-center justify-center gap-2 rounded-[14px] border border-[#E5E7EB] dark:border-[#2a2a2e] bg-white dark:bg-[#18181b] px-6 text-sm font-semibold text-[#111111] dark:text-[#f4f4f5] transition-all hover:bg-[#F5F5F5] dark:hover:bg-[#232327] active:bg-[#EEEEEE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 w-full sm:w-auto"
                        >
                          Preview Boomerang 🎞️
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Circular Shutter/Start Button */}
                      {session.phase === "setup" && (
                        <div className="flex justify-center">
                          <CaptureButton onCapture={session.start} disabled={!canStart} />
                        </div>
                      )}

                      {/* Secondary controls: Upload + Mirror + Camera switch */}
                      {session.phase === "setup" && (
                        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                          {/* Upload */}
                          <button
                            type="button"
                            onClick={() => setUploadOpen(true)}
                            className="inline-flex h-9 sm:h-10 items-center gap-1.5 sm:gap-2 rounded-[12px] sm:rounded-[14px] border border-[#E5E7EB] dark:border-[#2a2a2e] bg-white dark:bg-[#18181b] px-3 sm:px-4 text-xs sm:text-sm font-medium text-[#111111] dark:text-[#f4f4f5] transition-colors hover:bg-[#F5F5F5] dark:hover:bg-[#232327] active:bg-[#EEEEEE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2"
                          >
                            <Upload className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                            Upload
                          </button>

                          {/* Mirror toggle */}
                          <button
                            type="button"
                            onClick={() => setMirrored((v) => !v)}
                            aria-pressed={mirrored}
                            className={cn(
                              "inline-flex h-9 sm:h-10 items-center gap-1.5 sm:gap-2 rounded-[12px] sm:rounded-[14px] border px-3 sm:px-4 text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2",
                              mirrored
                                ? "border-[#4F46E5] bg-[#EEF2FF] dark:bg-[#1e1b3a] text-[#4F46E5]"
                                : "border-[#E5E7EB] dark:border-[#2a2a2e] bg-white dark:bg-[#18181b] text-[#111111] dark:text-[#f4f4f5] hover:bg-[#F5F5F5] dark:hover:bg-[#232327] active:bg-[#EEEEEE]",
                            )}
                          >
                            <FlipHorizontal2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                            Mirror
                          </button>

                          {/* Camera switch (mobile / multi-cam) - Dropdown removed for clean single Flip action */}
                          {hasMultipleCameras && (
                            <button
                              type="button"
                              onClick={switchCamera}
                              aria-label="Switch camera"
                              className="inline-flex h-9 sm:h-10 items-center gap-1.5 sm:gap-2 rounded-[12px] sm:rounded-[14px] border border-[#E5E7EB] dark:border-[#2a2a2e] bg-white dark:bg-[#18181b] px-3 sm:px-4 text-xs sm:text-sm font-medium text-[#111111] dark:text-[#f4f4f5] transition-colors hover:bg-[#F5F5F5] dark:hover:bg-[#232327] active:bg-[#EEEEEE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2"
                            >
                              <SwitchCamera className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                              Flip
                            </button>
                          )}
                        </div>
                      )}

                      {/* Primary controls: photo count + countdown + mode */}
                      <SessionFooter
                        phase={session.phase}
                        photoCount={session.photoCount}
                        countdownSeconds={session.countdownSeconds}
                        liveMode={session.liveMode}
                        onPhotoCount={session.setPhotoCount}
                        onCountdownSeconds={session.setCountdownSeconds}
                        onLiveMode={session.setLiveMode}
                        onStart={session.start}
                        canStart={canStart}
                        isTemplateActive={!!templateId}
                        showStartButton={false}
                      />
                    </>
                  )}
                </div>
              </div>

              {/* Photo strip preview slots */}
              <PreviewStrip
                photos={session.photos}
                total={session.photoCount}
                onRemovePhoto={(idx) => {
                  session.setPhotos((prev) => prev.filter((_, i) => i !== idx));
                  session.setLiveClips((prev) => prev.filter((_, i) => i !== idx));
                }}
              />
            </div>
          </>
        )}
      </Container>

      {/* ── Toast notification ────────────────────────────── */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="toast"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-x-0 bottom-6 z-50 mx-auto w-fit max-w-[90vw] rounded-[14px] bg-[#111111] px-4 py-2.5 text-center text-sm font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.18)]"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Upload multi-photo modal ──────────────────────── */}
      <UploadFlow
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        fixedCount={session.photoCount - session.photos.length}
        onFinish={(newPhotos) => {
          session.setPhotos((prev) => {
            const updated = [...prev, ...newPhotos].slice(0, session.photoCount);
            return updated;
          });
        }}
      />
      {/* ── Boomerang Modal ──────────────────────── */}
      <BoomerangModal
        open={boomerangOpen}
        onClose={() => setBoomerangOpen(false)}
        photos={session.photos}
      />
    </section>
  );
}
