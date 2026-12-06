import Constants from 'expo-constants';

// Debug builds may point at a local server via EXPO_PUBLIC_API_URL; release builds always use app.json's extra.apiUrl.
export function getApiUrl(): string {
  const override = process.env.EXPO_PUBLIC_API_URL;
  if (__DEV__ && override) return override;

  const configured = Constants.expoConfig?.extra?.apiUrl;
  if (typeof configured !== 'string' || configured.length === 0) throw new Error('extra.apiUrl is missing from app.json');
  return configured;
}
