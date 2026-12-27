import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

export interface VideoSize {
  width: number;
  height: number;
  durationMs: number;
}

/** Every call reads and writes files by their file:// address. A video that can't be read or written rejects with ERR_VIDEO. */
type VideoPrepModule = {
  /** How large a video looks, turned the way it is watched, and how long it runs. */
  info(uri: string): Promise<VideoSize>;
  /** Writes one picture of it as a JPEG no larger than `longSide`. */
  frame(uri: string, atMs: number, longSide: number, quality: number, to: string): Promise<{ width: number; height: number }>;
  /** Writes a cut, smaller H.264 copy without the camera's metadata. One at a time (ERR_BUSY). */
  shrink(uri: string, to: string, options: { startMs: number; endMs: number; shortSide: number; bitrate: number }): Promise<VideoSize>;
};

/** Makes videos ready to upload (android/…/VideoPrepModule.kt, ADR 0088). Null on iOS, where nothing does yet: only photos are offered there. */
export const VideoPrep = Platform.OS === 'android' ? requireNativeModule<VideoPrepModule>('VideoPrep') : null;
