"use client";

import { useState, type CSSProperties } from "react";
import type { PictureView } from "@/features/engine/contract";

/**
 * `className` must size the frame; the picture never does, so nothing moves
 * when it loads. The picture is then as large as fits the frame, with its own
 * rounded corners. The alt text is never drawn: on the TV it could give the
 * answer away.
 */
export function CluePicture({ picture, className }: { picture: PictureView; className: string }) {
  return <PictureFrame key={picture.src} picture={picture} className={className} />;
}

function PictureFrame({ picture, className }: { picture: PictureView; className: string }) {
  const [failed, setFailed] = useState(false);
  const [ratio, setRatio] = useState<number | null>(null);
  return (
    <figure className={`clue-picture ${failed ? "clue-picture--failed" : ""} ${className}`}>
      {failed ? (
        <span className="clue-picture__failed">Picture didn’t load</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- Next's optimizer fetches through its own router and can't reach /api/pictures on the custom server.
        <img
          src={picture.src}
          alt={picture.alt || "Picture for this clue"}
          decoding="async"
          draggable={false}
          style={{ "--ratio": ratio ?? 1, opacity: ratio ? 1 : 0 } as CSSProperties}
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            setRatio(naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1);
          }}
          onError={() => setFailed(true)}
        />
      )}
    </figure>
  );
}
