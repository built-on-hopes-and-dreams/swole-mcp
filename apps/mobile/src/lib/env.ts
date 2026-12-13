const required = (name: string, value: string | undefined) => {
  if (!value) throw new Error(`Missing ${name}. Copy apps/mobile/.env.example to apps/mobile/.env`);
  return value;
};

// EXPO_PUBLIC_* must be referenced statically to be inlined by Metro.
export const env = {
  apiBaseUrl: required('EXPO_PUBLIC_API_BASE_URL', process.env.EXPO_PUBLIC_API_BASE_URL),
  supabaseUrl: required('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabasePublishableKey: required('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
};
