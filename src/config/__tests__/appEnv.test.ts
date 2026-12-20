import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  getAppEnv,
  isBetaEnv,
  getStoragePrefix,
  getMultiplayerAppId,
} from '../appEnv';

describe('appEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to production environment settings', () => {
    vi.stubEnv('VITE_APP_ENV', '');
    expect(getAppEnv()).toBe('production');
    expect(isBetaEnv()).toBe(false);
    expect(getStoragePrefix()).toBe('atropelis_');
    expect(getMultiplayerAppId()).toBe('atropelis-simulator-p2p');
  });

  it('switches to isolated beta environment settings when VITE_APP_ENV is beta', () => {
    vi.stubEnv('VITE_APP_ENV', 'beta');
    expect(getAppEnv()).toBe('beta');
    expect(isBetaEnv()).toBe(true);
    expect(getStoragePrefix()).toBe('atropelis_beta_');
    expect(getMultiplayerAppId()).toBe('atropelis-simulator-p2p-beta');
  });
});
