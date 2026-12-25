import { Component, type ReactNode } from 'react'
import { Button } from './Button'

/**
 * A screen that breaks (a part of the app that couldn't load, a position
 * nothing can draw) says so and offers a way on, instead of a blank page; what
 * is around it, a live lesson above all, carries on. Going to another screen
 * (`at` changes) clears it.
 */
export class ScreenBoundary extends Component<{ at?: string; fallback?: ReactNode; onError?: (error: unknown) => void; children: ReactNode }, { failed: boolean; at?: string }> {
  state = { failed: false, at: this.props.at }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  static getDerivedStateFromProps(props: { at?: string }, state: { failed: boolean; at?: string }) {
    return props.at === state.at ? null : { failed: false, at: props.at }
  }
  componentDidCatch(error: unknown) {
    this.props.onError?.(error)
  }
  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.fallback !== undefined) return this.props.fallback
    return (
      <main className="grid min-h-svh place-items-center px-6 text-center">
        <div>
          <p className="text-[17px] text-on-bg">Something went wrong on this screen.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Button onClick={() => window.location.reload()}>Reload</Button>
            <Button
              variant="primary"
              onClick={() => {
                window.location.hash = '#/'
                this.setState({ failed: false })
              }}
            >
              Students
            </Button>
          </div>
        </div>
      </main>
    )
  }
}
