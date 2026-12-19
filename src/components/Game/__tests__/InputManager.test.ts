import { describe, it, expect } from 'vitest';
import { InputManager } from '../InputManager';

describe('InputManager', () => {
  it('tracks keyboard WASD and Arrow key states accurately', () => {
    const input = new InputManager();

    expect(input.getMovementInput()).toEqual({
      forward: false,
      backward: false,
      left: false,
      right: false,
    });

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' }));

    expect(input.getMovementInput()).toEqual({
      forward: true,
      backward: false,
      left: true,
      right: false,
    });

    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd' }));

    expect(input.getMovementInput()).toEqual({
      forward: false,
      backward: true,
      left: true,
      right: true,
    });

    input.destroy();
  });

  it('merges manualInput with keyboard state', () => {
    const input = new InputManager();
    input.setManualInput({ forward: true, backward: false, left: false, right: true });

    expect(input.getMovementInput()).toEqual({
      forward: true,
      backward: false,
      left: false,
      right: true,
    });

    input.destroy();
  });

  it('tracks Space (drift), Shift/N (nitro), manual actions, and reset cleanly', () => {
    const input = new InputManager();

    expect(input.getActionInput()).toEqual({ drift: false, nitro: false });

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }));
    expect(input.getActionInput()).toEqual({ drift: true, nitro: false });

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft', key: 'Shift' }));
    expect(input.getActionInput()).toEqual({ drift: true, nitro: true });

    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft', key: 'Shift' }));
    expect(input.getActionInput()).toEqual({ drift: false, nitro: false });

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', key: 'n' }));
    expect(input.getActionInput()).toEqual({ drift: false, nitro: true });
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyN', key: 'n' }));

    input.setManualActions({ drift: true });
    expect(input.getActionInput()).toEqual({ drift: true, nitro: false });
    input.setManualActions({ nitro: true });
    expect(input.getActionInput()).toEqual({ drift: true, nitro: true });

    input.reset();
    expect(input.getActionInput()).toEqual({ drift: false, nitro: false });
    expect(input.getMovementInput()).toEqual({
      forward: false,
      backward: false,
      left: false,
      right: false,
    });

    input.destroy();
  });
});
