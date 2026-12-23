import { useEffect } from "react";
import type { Slide } from "@annual/shared";
import { slidePicture } from "../design-system/stageAppearance";

interface AssetPreloaderProps {
  slides: Slide[];
  currentIndex: number;
}

export function AssetPreloader({ slides, currentIndex }: AssetPreloaderProps) {
  useEffect(() => {
    const candidates = [slides[currentIndex + 1], slides[currentIndex + 2]];
    for (const s of candidates) {
      if (!s) continue;
      const urls: string[] = [];
      const picture = slidePicture(s);
      if (picture) urls.push(picture.url);
      if ("imageUrl" in s.data && s.data.imageUrl) urls.push(s.data.imageUrl);
      if ("avatarUrl" in s.data && s.data.avatarUrl) urls.push(s.data.avatarUrl);
      if (s.layout === "gallery") {
        s.data.items.forEach((item) => {
          if (item?.url) urls.push(item.url);
        });
      }
      if (s.layout === "sandbox" && s.data.mode === "image" && s.data.mediaUrl) {
        urls.push(s.data.mediaUrl);
      }
      if (s.layout === "canvas") {
        if (!picture && s.data.backgroundImageUrl) urls.push(s.data.backgroundImageUrl);
        s.data.elements.forEach((el) => {
          if (el?.imageUrl) urls.push(el.imageUrl);
        });
      }
      for (const imgUrl of urls) {
        const img = new Image();
        img.src = imgUrl;
      }
    }
  }, [slides, currentIndex]);

  return null;
}
