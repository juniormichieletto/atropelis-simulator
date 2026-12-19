export class InputManager {
  keys: { [key: string]: boolean } = {};
  manualInput = { forward: false, backward: false, left: false, right: false };
  manualActions = { drift: false, nitro: false };
  
  private keydownHandler: (e: KeyboardEvent) => void;
  private keyupHandler: (e: KeyboardEvent) => void;

  constructor() {
    this.keydownHandler = (e: KeyboardEvent) => {
      this.keys[e.code] = true;
      this.keys[e.key] = true;
    };
    this.keyupHandler = (e: KeyboardEvent) => {
      this.keys[e.code] = false;
      this.keys[e.key] = false;
    };

    window.addEventListener('keydown', this.keydownHandler);
    window.addEventListener('keyup', this.keyupHandler);
  }

  setManualInput(input: typeof this.manualInput) {
    this.manualInput = input;
  }

  setManualActions(actions: Partial<typeof this.manualActions>) {
    this.manualActions = { ...this.manualActions, ...actions };
  }

  /** Clears all held keyboard and manual inputs (e.g. when the tab loses focus). */
  reset() {
    this.keys = {};
    this.manualInput = { forward: false, backward: false, left: false, right: false };
    this.manualActions = { drift: false, nitro: false };
  }

  getMovementInput() {
    return {
      forward: this.keys['ArrowUp'] || this.keys['KeyW'] || this.keys['w'] || this.manualInput.forward,
      backward: this.keys['ArrowDown'] || this.keys['KeyS'] || this.keys['s'] || this.manualInput.backward,
      left: this.keys['ArrowLeft'] || this.keys['KeyA'] || this.keys['a'] || this.manualInput.left,
      right: this.keys['ArrowRight'] || this.keys['KeyD'] || this.keys['d'] || this.manualInput.right,
    };
  }

  getActionInput(): { drift: boolean; nitro: boolean } {
    return {
      drift: Boolean(this.keys['Space'] || this.keys[' '] || this.manualActions.drift),
      nitro: Boolean(
        this.keys['ShiftLeft'] ||
        this.keys['ShiftRight'] ||
        this.keys['Shift'] ||
        this.keys['KeyN'] ||
        this.keys['n'] ||
        this.keys['N'] ||
        this.manualActions.nitro
      ),
    };
  }

  destroy() {
    window.removeEventListener('keydown', this.keydownHandler);
    window.removeEventListener('keyup', this.keyupHandler);
  }
}
