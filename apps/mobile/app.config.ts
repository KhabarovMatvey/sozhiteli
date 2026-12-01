import type { ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  return googleServicesFile ? { ...config, android: { ...config.android, googleServicesFile } } : config;
};
