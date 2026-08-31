import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  failed: boolean
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('FloodLens render failure', error, info.componentStack)
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="fatal-state">
          <span className="eyebrow">FloodLens recovery</span>
          <h1>The explorer could not finish rendering</h1>
          <p>
            Your selected event is safe. Reload to restore the last published
            catalog.
          </p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload FloodLens
          </button>
        </main>
      )
    }
    return this.props.children
  }
}
