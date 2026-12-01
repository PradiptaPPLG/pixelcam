"use client";

import { Download, FileImage, Film, Sparkles } from "lucide-react";
import DownloadButton from "./DownloadButton";
import type { FilterPreset } from "@/utils/filter";
import type { ThemePreset } from "@/utils/theme";

export interface ExportDimensions {
  width: number;
  height: number;
}

interface ExportPanelProps {
  theme: ThemePreset;
  filter: FilterPreset;
  photoCount: number;
  size: ExportDimensions;
  scale: number;
  isExporting: boolean;
  isLiveMode?: boolean;
  isExportingLive?: boolean;
  liveExportProgress?: number;
  onDownloadPng: () => void;
  onDownloadJpg: () => void;
  onDownloadVideo?: () => void;
  onDownloadGif?: () => void;
  onBack: () => void;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="text-[13px] text-[#6B7280]">{label}</span>
      <span className="text-right text-[13px] font-semibold text-[#111111] dark:text-[#f4f4f5]">
        {value}
      </span>
    </div>
  );
}

/**
 * Right-hand export card: a summary of the strip's settings plus the PNG/JPG
 * download actions.
 */
export default function ExportPanel({
  theme,
  filter,
  photoCount,
  size,
  scale,
  isExporting,
  isLiveMode = false,
  isExportingLive = false,
  liveExportProgress = 0,
  onDownloadPng,
  onDownloadJpg,
  onDownloadVideo,
  onDownloadGif,
  onBack,
}: ExportPanelProps) {
  const measured = size.width > 0 && size.height > 0;
  const stripSize = measured ? `${size.width} × ${size.height} px` : "-";
  const resolution = measured
    ? `${size.width * scale} × ${size.height * scale} px`
    : "-";
  const busy = isExporting || isExportingLive;

  return (
    <div className="flex flex-col gap-5 rounded-[24px] border border-[#E5E7EB] dark:border-[#2a2a2e] bg-white dark:bg-[#18181b] p-6 shadow-[0_4px_12px_rgba(0,0,0,0.04)]">
      <div>
        <h2 className="text-[15px] font-semibold text-[#111111] dark:text-[#f4f4f5]">Export</h2>
        <p className="mt-0.5 text-[13px] text-[#6B7280] dark:text-[#a1a1aa]">
          {isLiveMode
            ? "Your PhotoLiveBooth strip, ready as Video, GIF, or Photo."
            : "Your photostrip, ready to download."}
        </p>
      </div>

      <div className="divide-y divide-[#F0F0F0] dark:divide-[#2a2a2e] rounded-[16px] bg-[#FAFAFA] dark:bg-[#111114] px-4">
        <InfoRow label="Theme" value={`${theme.emoji} ${theme.name}`} />
        <InfoRow label="Filter" value={filter.name} />
        {isLiveMode && <InfoRow label="Mode" value="Live Booth (3s)" />}
        <InfoRow label="Photos" value={String(photoCount)} />
        <InfoRow label="Strip size" value={stripSize} />
        <InfoRow label="Est. resolution" value={resolution} />
      </div>

      <div className="flex flex-col gap-2.5">
        {isLiveMode && onDownloadVideo && onDownloadGif ? (
          <>
            <DownloadButton
              onClick={onDownloadVideo}
              variant="primary"
              loading={isExportingLive}
              disabled={busy}
              icon={<Film className="h-4 w-4" aria-hidden="true" />}
            >
              {isExportingLive
                ? `Rendering (${liveExportProgress}%)…`
                : "Download Video"}
            </DownloadButton>
            <DownloadButton
              onClick={onDownloadGif}
              variant="secondary"
              disabled={busy}
              icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
            >
              Download GIF
            </DownloadButton>
            <div className="grid grid-cols-2 gap-2">
              <DownloadButton
                onClick={onDownloadPng}
                variant="secondary"
                disabled={busy}
                icon={<Download className="h-4 w-4" aria-hidden="true" />}
              >
                PNG
              </DownloadButton>
              <DownloadButton
                onClick={onDownloadJpg}
                variant="secondary"
                disabled={busy}
                icon={<FileImage className="h-4 w-4" aria-hidden="true" />}
              >
                JPG
              </DownloadButton>
            </div>
          </>
        ) : (
          <>
            <DownloadButton
              onClick={onDownloadPng}
              variant="primary"
              loading={isExporting}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Download PNG
            </DownloadButton>
            <DownloadButton
              onClick={onDownloadJpg}
              variant="secondary"
              disabled={isExporting}
              icon={<FileImage className="h-4 w-4" aria-hidden="true" />}
            >
              Download JPG
            </DownloadButton>
          </>
        )}

        <button
          onClick={onBack}
          className="mt-1 w-full py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#2a2a2e] text-[13px] font-semibold text-[#6B7280] dark:text-[#a1a1aa] bg-white dark:bg-[#18181b] hover:bg-gray-50 dark:hover:bg-[#232327] hover:text-[#111111] dark:hover:text-[#f4f4f5] transition-colors"
        >
          Back to Stickers
        </button>
      </div>
    </div>
  );
}
