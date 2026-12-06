'use client';

import {
  centeredProfilePhoto,
  frameProfilePhoto,
  maxProfilePhotoZoom,
  moveProfilePhoto,
  profilePhotoCrop,
  profilePhotoSize,
  unreadablePhotoMessage,
} from '@sozhiteli/api-client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { drawPhoto, encodePhoto } from '@/lib/prepare-photo';

export function ProfilePhotoCrop({
  source,
  busy,
  onSave,
  onCancel,
}: {
  source: File | string;
  busy: boolean;
  onSave: (jpeg: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [image, setImage] = useState<ImageBitmap>();
  const [framing, setFraming] = useState(centeredProfilePhoto);
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const disabled = busy || encoding;

  useEffect(() => {
    let active = true;
    let bitmap: ImageBitmap | undefined;
    async function load() {
      try {
        const file =
          typeof source === 'string'
            ? new Blob([Uint8Array.from(atob(source), (char) => char.charCodeAt(0))], { type: 'image/jpeg' })
            : source;
        bitmap = await createImageBitmap(file);
        if (active) setImage(bitmap);
        else bitmap.close();
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    return () => {
      active = false;
      bitmap?.close();
    };
  }, [source]);

  useLayoutEffect(() => {
    if (canvas.current && image) {
      drawPhoto(canvas.current, image, profilePhotoCrop(image.width, image.height, framing));
    }
  }, [image, framing]);

  function move(dx: number, dy: number) {
    if (!disabled && image) {
      setFraming((current) => moveProfilePhoto(image.width, image.height, current, dx, dy));
    }
  }

  return (
    <div className="stack stack-tight">
      {image ? (
        <>
          <p className="hint" id="photo-crop-hint">
            Перетащите фото, чтобы настроить кадр для списка анкет. С клавиатуры используйте стрелки.
          </p>
          <canvas
            ref={canvas}
            className="profile-photo-crop"
            width={profilePhotoSize}
            height={profilePhotoSize}
            tabIndex={0}
            role="group"
            aria-label="Кадр фото профиля"
            aria-describedby="photo-crop-hint"
            onKeyDown={(event) => {
              const directions = {
                ArrowLeft: [-1, 0],
                ArrowRight: [1, 0],
                ArrowUp: [0, -1],
                ArrowDown: [0, 1],
              };
              const direction = directions[event.key as keyof typeof directions];
              if (!direction) return;
              event.preventDefault();
              move(direction[0]! * 0.05, direction[1]! * 0.05);
            }}
            onPointerDown={(event) => {
              if (disabled || !event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            }}
            onPointerMove={(event) => {
              const previous = drag.current;
              if (previous?.id !== event.pointerId) return;
              const size = event.currentTarget.getBoundingClientRect().width;
              move((event.clientX - previous.x) / size, (event.clientY - previous.y) / size);
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
          />
          <label className="profile-photo-zoom">
            Масштаб
            <input
              type="range"
              min={1}
              max={maxProfilePhotoZoom}
              step={0.01}
              value={framing.zoom}
              disabled={disabled}
              onChange={(event) => {
                const zoom = Number(event.currentTarget.value);
                setFraming((current) => frameProfilePhoto(image.width, image.height, { ...current, zoom }));
              }}
            />
          </label>
        </>
      ) : (
        !error && (
          <p className="hint" role="status">
            Готовим фото…
          </p>
        )
      )}
      {error && (
        <p className="alert" role="alert">
          {unreadablePhotoMessage}
        </p>
      )}
      <div className="profile-photo-actions">
        <button
          className="btn btn-primary"
          type="button"
          disabled={disabled || !image}
          onClick={async () => {
            if (!canvas.current) return;
            setEncoding(true);
            setError(false);
            try {
              await onSave(await encodePhoto(canvas.current));
            } catch {
              setError(true);
            } finally {
              setEncoding(false);
            }
          }}
        >
          {disabled ? 'Сохраняем…' : 'Сохранить фото'}
        </button>
        <button className="btn" type="button" disabled={disabled} onClick={onCancel}>
          Отмена
        </button>
      </div>
    </div>
  );
}
