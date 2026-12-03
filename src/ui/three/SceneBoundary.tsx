import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface SceneBoundaryProps {
  /** Shown instead of the scene if it throws while rendering, for example the static picture. */
  fallback: ReactNode;
  /** Called once when the scene throws, so the caller can switch to its static path. */
  onError?: (error: unknown) => void;
  children: ReactNode;
}

/** Keeps a failing 3D scene from taking the whole app down: it shows the static fallback instead. */
export class SceneBoundary extends Component<SceneBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[ghost] 3D scene failed, showing the still picture', error, info.componentStack);
    this.props.onError?.(error);
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
