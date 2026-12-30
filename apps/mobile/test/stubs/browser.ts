// Stands in for expo-web-browser and expo-linking in render tests: a test says what the browser comes back with.
export const browser: { back: (url: string) => { type: string; url?: string } } = { back: () => ({ type: 'cancel' }) };
export const openAuthSessionAsync = async (url: string) => browser.back(url);
export const parse = (url: string) => ({ queryParams: Object.fromEntries(new URL(url).searchParams) });
export const createURL = (path: string) => `swole://${path}`;
