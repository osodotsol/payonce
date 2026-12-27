// The photo behind the hero: light trails at night, by Markus Spiske (docs/CREDITS.md). It is decoration, so it has no
// text. The colours are graded in globals.css. Phones get a crop of their own.

import { PHOTO } from "@/lib/links";

const TALL = "(max-width: 48rem)";
const WIDE = "(min-width: 48.01rem)";
const set = (name: string, type: string, widths: number[]) => widths.map((w) => `/hero/${name}-${w}.${type} ${w}w`).join(", ");
const wide = (type: string) => set("trails", type, [1280, 1920, 2560]);
const tall = (type: string) => set("trails-tall", type, [640, 1080]);
/** The same photo, 24 pixels wide. It is there from the first paint. */
const BLUR = "data:image/webp;base64,UklGRlwAAABXRUJQVlA4IFAAAADwAwCdASoYAA4APu1krU2ppaSiMAgBMB2JZQCpFL/DA17fJsdAwcrAAP70HZpjfh0s5Yfo0PCKCic0YtoBi4uionwWh1ef41bGZuwthowAAA==";

export const HeroPhoto = () => (
  <>
    <link rel="preload" as="image" type="image/avif" media={WIDE} imageSrcSet={wide("avif")} imageSizes="100vw" fetchPriority="high" />
    <link rel="preload" as="image" type="image/avif" media={TALL} imageSrcSet={tall("avif")} imageSizes="100vw" fetchPriority="high" />
    <div className="photo" aria-hidden="true" style={{ backgroundImage: `url(${BLUR})` }}>
      <picture>
        <source media={TALL} type="image/avif" srcSet={tall("avif")} sizes="100vw" />
        <source media={TALL} type="image/webp" srcSet={tall("webp")} sizes="100vw" />
        <source type="image/avif" srcSet={wide("avif")} sizes="100vw" />
        <img src="/hero/trails-1920.webp" srcSet={wide("webp")} sizes="100vw" width="1920" height="1080" alt="" fetchPriority="high" />
      </picture>
    </div>
  </>
);

export const PhotoCredit = () => <>Hero photo: <a href={PHOTO.url}>{PHOTO.by}, Pexels</a></>;
