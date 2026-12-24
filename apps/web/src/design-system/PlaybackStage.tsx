import { Component, createRef, type ComponentProps } from "react";
import { useStageReducedMotion } from "./useStageReducedMotion";
import { transitionTime } from "@annual/shared";
import { StageCanvas } from "./StageCanvas";

type Frame = ComponentProps<typeof StageCanvas>;
type Props = { frame: Frame; id: string; duration: number; visible: boolean };
type State = { current: Props; outgoing?: Frame; sequence: number };

// Keep the previous, already mounted stage opaque under the incoming stage.
// Never fade the page itself or remount an outgoing player to recreate a frame.
class StagePair extends Component<Props, State> {
  state: State = { current: this.props, sequence: 0 };
  private root = createRef<HTMLDivElement>();
  private fade?: Animation;

  static getDerivedStateFromProps(next: Props, state: State): State {
    const { current, sequence } = state;
    const canFade = next.visible && current.visible && next.duration > 0 &&
      current.frame.snapshot.activeDeckId === next.frame.snapshot.activeDeckId;
    const changed = current.id !== next.id;
    return {
      current: next,
      outgoing: canFade ? (changed ? current.frame : state.outgoing) : undefined,
      sequence: changed ? sequence + 1 : sequence
    };
  }

  componentDidUpdate(_: Props, previous: State) {
    const { sequence, outgoing, current } = this.state;
    if (!outgoing || sequence !== previous.sequence) {
      this.fade?.cancel();
      this.fade = undefined;
    }
    if (!outgoing || sequence === previous.sequence) return;
    const root = this.root.current!;
    const old = root.firstElementChild!;
    const incoming = root.lastElementChild!;
    // An embedded document can continue playing sound outside our control.
    if (old.querySelector("iframe") || !incoming.animate) {
      this.setState({ outgoing: undefined });
      return;
    }
    old.querySelectorAll<HTMLMediaElement>("video,audio").forEach(player => player.pause());
    this.fade = incoming.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: current.duration, easing: "ease-in-out" });
    this.fade.onfinish = () => {
      if (sequence === this.state.sequence) this.setState({ outgoing: undefined });
    };
  }

  componentWillUnmount() {
    this.fade?.cancel();
  }

  render() {
    const { sequence, current, outgoing } = this.state;
    return <div ref={this.root} className="relative w-full aspect-video isolate overflow-hidden"
      data-transition-ms={current.duration}>
      {outgoing && <div key={sequence - 1} className="absolute inset-0 isolate" inert aria-hidden="true">
        <StageCanvas {...outgoing} videoMode="still"/>
      </div>}
      <div key={sequence} className="absolute inset-0 isolate">
        <StageCanvas {...current.frame}/>
      </div>
    </div>;
  }
}

export function PlaybackStage(frame: Frame) {
  const reduced = useStageReducedMotion();
  const { snapshot, deck } = frame;
  const slide = frame.overrideSlide ?? deck.slides[snapshot.currentSlideIndex] ?? deck.slides[0];
  const ms = transitionTime(slide?.transitionMs ?? deck.transitionMs);
  return <StagePair frame={frame} id={slide?.id ?? ""}
    duration={!reduced && ms !== "auto" ? ms : 0}
    visible={snapshot.curtainOpen && !snapshot.blackout}/>;
}
