export type SphereRow = 'zenith' | 'upper' | 'horizon' | 'lower' | 'nadir';

export type AiQualityPreset = '8k' | '4k';

export interface SphereTarget {
  id: string;
  label: string;
  row: SphereRow;
  yawDeg: number;
  pitchDeg: number;
  index: number;
}

export interface FrameAngles {
  yaw: number;
  pitch: number;
  roll: number;
  targetId?: string;
}

export interface SelectedFrame {
  id: string;
  uri: string;
  fileName: string;
  mimeType: string;
  width?: number;
  height?: number;
  fileSize?: number;
  source: 'camera' | 'gallery';
  targetId?: string;
  angles?: FrameAngles;
  /** Lens data from the camera's EXIF (lost when the frame is re-encoded for upload). */
  lens?: FrameLens;
}

export interface FrameLens {
  /** EXIF FocalLengthIn35mmFilm (mm); lets the server compute the real field of view. */
  focal35mm?: number;
  /** EXIF FocalLength (mm, physical); diagnostic only. */
  focalMm?: number;
}

export interface HealthResponse {
  status: string;
  hugin_ready: boolean;
  hugin_tools: Record<string, boolean>;
  opencv_version: string;
  ai_enhanced?: boolean;
  ai_ready?: boolean;
  ai_model?: string;
  ai_backend?: string;
}

export interface StitchResponse {
  job_id: string;
  engine: 'hugin' | 'opencv' | string;
  output_url: string;
  filename: string;
  width: number | null;
  height: number | null;
  haov?: number;
  vaov?: number;
  is_full_360?: boolean;
  ai_enhanced?: boolean;
  ai_model?: string;
  ai_backend?: string;
  ai_quality?: AiQualityPreset | string;
  ai_duration_ms?: number;
  fallback_reason?: string;
  /** Small (<= 2048 px wide) viewing copy for the 360 viewer; absent for older jobs / small outputs. */
  preview_url?: string;
  preview_width?: number;
  preview_height?: number;
  /** The 4K copy the server makes from an 8K scan; absent for older jobs and 4K scans. */
  output_url_4k?: string;
}

export interface PanoramaHistoryItem extends StitchResponse {
  fullImageUrl: string;
  /** Absolute URL of the server's small viewing copy, when the server made one. */
  previewImageUrl?: string;
  /** Where the 4K copy of an 8K scan is (server URL, or file:// once saved). */
  fullImageUrl4k?: string;
  createdAt: number;
  frameCount: number;
  elapsedSeconds: number;
}

export interface SavedPanoramaItem {
  id: string;
  jobId: string;
  title: string;
  /** On-device JPEG (`documentDirectory/panoramas/<job_id>.jpg`, GPano XMP intact). */
  fileUri: string;
  /** On-device 4K copy of an 8K scan (`<job_id>_4k.jpg`). */
  fileUri4k?: string;
  /** Small 2:1 preview JPEG for gallery grids (falls back to `fileUri`). */
  thumbnailUri: string;
  /** Derived from the actual pixel width: `4K` / `8K`, or `2K` / `2.5K` for older scans. */
  qualityLabel: string;
  /** True for wide (non-360°) panoramas. */
  isPartial: boolean;
  createdAt: number;
  frameCount: number;
  isEnhanced: boolean;
  width: number | null;
  height: number | null;
  haov?: number;
  vaov?: number;
  isFull360?: boolean;
  engine?: string;
  aiQuality?: AiQualityPreset | string;
}

/** An unfinished capture kept on the phone: still missing shots, or complete but not stitched. */
export interface CaptureDraft {
  id: string;
  createdAt: number;
  frames: SelectedFrame[];
  /** True when every guided shot was taken (or the photos were picked from the phone gallery). */
  isComplete: boolean;
}

export type ConnectionState = 'idle' | 'checking' | 'ready' | 'opencv_only' | 'offline';

export interface StitchProgress {
  phase: 'uploading' | 'stitching' | 'enhancing';
  uploadProgress: number; // 0..1
  serverProgress?: number; // 0..100
  stageLabel?: string;
  elapsedSeconds: number;
  /** Quick look at the sphere while the full panorama is still being made. */
  earlyPreviewUrl?: string;
}

export interface AppUserSession {
  mode: 'firebase' | 'guest';
  uid: string;
  email: string | null;
  displayName: string | null;
  /** The sign-in account's own picture (Google's), when it has one. */
  photoURL: string | null;
  providerLabel: string;
}
