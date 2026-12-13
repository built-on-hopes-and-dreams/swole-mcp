import { KeypadFieldModule } from '../../../modules/keypad-field';
import { createKeypad } from './fields';

/** The app's one keypad registry (fields.ts), wired to the native field module. */
export const keypad = createKeypad({ native: KeypadFieldModule });
