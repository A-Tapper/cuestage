import type { Project } from "./project";

export async function checkImage(source: string) {
  const image = new Image();
  image.src = source;
  await image.decode();
}

function slideImages(slide: Project["slides"][number]) {
  return [
    ...("image" in slide && slide.image ? [slide.image] : []),
    ...(slide.kind === "story" ? Object.entries(slide.templateValues ?? {})
      .filter(([key, value]) => key.startsWith("img") && value !== "")
      .map(([, value]) => value) : []),
  ];
}
export function projectImageSize(project: Project) {
  return project.slides.reduce((sum, slide) => sum + slideImages(slide).reduce((total, value) => total + value.length, 0), 0);
}

// Decode sequentially so large projects do not allocate every bitmap at once.
export async function checkProjectImages(project: Project) {
  if (projectImageSize(project) > 90 * 1024 ** 2)
    throw new Error("В проекте слишком много изображений. Уменьшите размер перед импортом.");
  for (const [index, slide] of project.slides.entries()) {
    try {
      for (const source of slideImages(slide)) await checkImage(source);
    } catch {
      throw new Error("Слайд " + (index + 1) + ". Не удалось открыть изображение. Замените его и повторите.");
    }
  }
  return project;
}
