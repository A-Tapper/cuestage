import { Component, type ReactNode } from "react";

type Props = { slide: unknown; children: ReactNode; className?: string; message?: string };

// Stored decks can hold malformed data; one bad slide must not unmount the app.
export class SlideBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.slide !== this.props.slide) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    // The audience and the hall screen get a blank slide, not an error meant for the author.
    const quiet = /^\/(join|stage)\//.test(window.location.pathname);
    return <div className={(this.props.className ?? "absolute inset-0") +
      " flex items-center justify-center bg-[#050814] p-6 text-center text-sm text-slate-300"}>
      {!quiet && (this.props.message ?? "Слайд не удалось показать. Откройте его в редакторе и проверьте содержимое.")}
    </div>;
  }
}
