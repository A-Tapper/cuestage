import { useEffect, useRef, useState } from "react";
import { BarChart3, CircleHelp, PanelsTopLeft, Trophy } from "lucide-react";
import { SLIDE_ARCHETYPES, type Slide, type PublicPresentationConfig, type PresentationSnapshot } from "@annual/shared";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";

export function slideTitle(slide: Slide, deck:PublicPresentationConfig) {
  if (slide.layout === "chapter") {
    const title = slide.data.headline ?? deck.products.find(p => p.id === slide.productId)?.name;
    return title || slide.data.milestone || "Заставка главы";
  }
  if (slide.layout === "quote") return slide.data.quote;
  if (slide.layout === "interactive") {
    if (slide.data.interactiveType === "quiz-results") {
      return slide.data.headline || "Итоги квиза";
    }
    const quiz = slide.data.interactiveType === "quiz";
    return (quiz ? deck.quizzes : deck.polls)[slide.data.interactiveId]?.question || (quiz ? "Квиз" : "Опрос");
  }
  if ("headline" in slide.data && slide.data.headline) return slide.data.headline;
  return SLIDE_ARCHETYPES.find(a=>a.layout===slide.layout)?.label || "Слайд";
}

type Props = {deck:PublicPresentationConfig; snapshot:PresentationSnapshot; jump:(index:number)=>void};

function Thumb({deck,snapshot,jump,index}:Props & {index:number}) {
  const slide = deck.slides[index];
  const active = index === snapshot.currentSlideIndex;
  const ref = useRef<HTMLButtonElement>(null);
  const [visible,setVisible] = useState(false);
  const product = deck.products.find(p=>p.id === slide.productId);
  const label = slideTitle(slide,deck);
  const title = [index+1, product?.name,label].filter(Boolean).join(" · ");
  useEffect(()=>{
    if (!ref.current) return;
    const observer = new IntersectionObserver(entries=>setVisible(entries[0].isIntersecting),{rootMargin:"150px"});
    observer.observe(ref.current);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if (active) ref.current?.scrollIntoView({block:"nearest",inline:"nearest"});
  },[active]);
  // Embedded players must only run once, on the actual stage.
  const embed = slide.layout === "sandbox";
  const step = active ? snapshot.currentStepIndex : 0;
  return <button className="dc-thumb" ref={ref} data-layout={slide.layout} aria-current={active?"step":undefined}
    onClick={()=>jump(index)} aria-label={title} title={title}>
    <div className="dc-mini" aria-hidden="true" inert>
      {visible && !embed ? <StageCanvas thumbnail deck={deck} snapshot={snapshot} overrideSlide={slide} overrideStepIndex={step} enableCurtain={false}>
        <SlideRenderer deck={deck} snapshot={snapshot} overrideSlide={slide} overrideStepIndex={step} animate={false}/>
      </StageCanvas> : <PanelsTopLeft/>}
    </div>
    <span><b>{index+1}</b>
      {slide.layout === "interactive" &&
        (slide.data.interactiveType === "quiz-results" ? (
          <Trophy />
        ) : slide.data.interactiveType === "quiz" ? (
          <CircleHelp />
        ) : (
          <BarChart3 />
        ))}
      <span>{label}</span>
    </span>
  </button>;
}

export function Filmstrip(props:Props) {
  return <nav className="dc-strip" aria-label="Слайды">
    {props.deck.slides.map((s,index)=><Thumb key={s.id} {...props} index={index}/>)}
  </nav>;
}
