import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// The pretend browser cannot draw. Saying so, as a browser without 3D would, avoids a warning.
HTMLCanvasElement.prototype.getContext = () => null;

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.resetModules();
});
