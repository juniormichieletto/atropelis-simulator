export type AppEnv = 'production' | 'beta';

export function getAppEnv(): AppEnv {
  return import.meta.env.VITE_APP_ENV === 'beta' ? 'beta' : 'production';
}

export function isBetaEnv(): boolean {
  return getAppEnv() === 'beta';
}

export function getStoragePrefix(): string {
  return isBetaEnv() ? 'atropelis_beta_' : 'atropelis_';
}

export function getMultiplayerAppId(): string {
  return isBetaEnv() ? 'atropelis-simulator-p2p-beta' : 'atropelis-simulator-p2p';
}
