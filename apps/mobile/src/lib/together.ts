/** Words that stay on one line, a number and its unit: "4,630 kg" never ends a line on "4,630". */
export const together = (text: string) => text.replaceAll(' ', '\u00A0');
