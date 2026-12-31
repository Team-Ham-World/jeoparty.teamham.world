"use client";

import { useRef } from "react";
import {
  MAX_PICTURE_ALT,
  MAX_PICTURE_BYTES,
  pictureSrc,
  type CluePicture as PackPicture,
  type PictureId,
} from "@/features/content";
import { CluePicture } from "@/features/ui/clue-picture";
import { Icon } from "@/features/ui/icons";

const JPEG_ATTEMPTS = [
  [1600, 0.82],
  [1200, 0.7],
] as const;

export async function storePicture(
  file: File,
  upload: (jpeg: Blob) => Promise<PictureId>,
): Promise<PictureId> {
  return upload(await toJpeg(file));
}

async function toJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} isn’t a picture this browser can open.`);
  });
  try {
    for (const [edge, quality] of JPEG_ATTEMPTS) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error(`Couldn’t prepare ${file.name} for upload.`);
      // JPEG has no transparency: see-through parts would otherwise turn black.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (!jpeg) throw new Error(`Couldn’t prepare ${file.name} for upload.`);
      if (jpeg.size <= MAX_PICTURE_BYTES) return jpeg;
    }
  } finally {
    bitmap.close();
  }
  throw new Error(`${file.name} is too detailed to upload. Try a smaller picture.`);
}

export function firstImageFile(files: FileList | readonly File[] | undefined): File | null {
  return [...(files ?? [])].find((file) => file.type.startsWith("image/")) ?? null;
}

/** The open clue's picture: a button until there is one, then a small one with its controls beside it. */
export function PictureField({
  picture,
  uploading,
  onFile,
  onRemove,
  onDescribe,
}: {
  picture: PackPicture | undefined;
  uploading: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
  onDescribe: (alt: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  return (
    <div className="ed-picture">
      {picture ? (
        <>
          <CluePicture
            picture={{ src: pictureSrc(picture.id), alt: picture.alt }}
            className="ed-picture__preview"
          />
          <label className="field">
            <span className="field__label">Picture description</span>
            <input
              className="input"
              value={picture.alt}
              maxLength={MAX_PICTURE_ALT}
              placeholder="Not the answer"
              onChange={(event) => onDescribe(event.target.value)}
            />
          </label>
        </>
      ) : null}
      <div className="row">
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file);
          }}
        />
        <button
          ref={addButton}
          type="button"
          className="btn btn--small"
          aria-busy={uploading || undefined}
          onClick={() => input.current?.click()}
        >
          {uploading ? (
            "Uploading…"
          ) : picture ? (
            <span>
              Replace <span className="sr-only">picture</span>
            </span>
          ) : (
            <>
              <Icon name="picture" /> Add picture
            </>
          )}
        </button>
        {picture ? (
          <button
            type="button"
            className="btn btn--small"
            onClick={() => {
              onRemove();
              addButton.current?.focus(); // This button goes with the picture.
            }}
          >
            Remove <span className="sr-only">picture</span>
          </button>
        ) : (
          <span className="field__hint ed-picture__hint">or paste or drop one</span>
        )}
      </div>
    </div>
  );
}
