import type { Project } from "./project";

export async function checkImage(source: string) {
  const image = new Image();
  image.src = source;
  await image.decode();
}

// Decode sequentially so large projects do not allocate every bitmap at once.
export async function checkProjectImages(project: Project) {
  const size = project.slides.reduce((sum, s) => sum + ("image" in s && s.image ? s.image.length : 0), 0);
  if (size > 90 * 1024 ** 2)
    throw new Error("В проекте слишком много изображений. Уменьшите размер перед импортом.");
  for (const [index, slide] of project.slides.entries()) {
    if (!("image" in slide) || !slide.image) continue;
    try {
      await checkImage(slide.image);
    } catch {
      throw new Error("Слайд " + (index + 1) + ". Не удалось открыть изображение. Замените его и повторите.");
    }
  }
  return project;
}
