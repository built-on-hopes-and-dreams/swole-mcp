// The time field without its wheels: tests call `onChange` as the wheels would.
import { createElement } from 'react';
export const TimeField = (props: Record<string, unknown>) => createElement('TimeField', props);
