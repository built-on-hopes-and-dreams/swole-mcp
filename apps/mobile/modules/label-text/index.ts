import { requireNativeModule } from 'expo';

/** One line of recognised text with its box (image pixels on Android, points on iOS). */
export interface TextLine {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type LabelTextModule = {
  /** The lines of text in a photo (file:// URI), read on the phone by ML Kit's bundled model. */
  recognize(uri: string): Promise<TextLine[]>;
};

/** Label text recognition (lifestyle D-4): android/…/LabelTextModule.kt, ios/LabelTextModule.swift. */
export const LabelText = requireNativeModule<LabelTextModule>('LabelText');
