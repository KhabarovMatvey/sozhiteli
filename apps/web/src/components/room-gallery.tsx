'use client';

import { networkProblem, problemMessage, unreadablePhotoMessage } from '@sozhiteli/api-client';
import { roomPhotoReasons, useRoomPhotoGallery } from '@sozhiteli/api-client/profile-photo';
import { useRef, useState } from 'react';

import { ProfileImage } from './avatar';
import { useApi } from '@/lib/api';
import { prepareRoomPhoto } from '@/lib/prepare-photo';

type Reason = (typeof roomPhotoReasons)[number][0];

export function RoomGallery({ owner }: { owner: string }) {
  const api = useApi();
  const gallery = useRoomPhotoGallery(api.profile, owner);
  const own = owner === 'me';
  const input = useRef<HTMLInputElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<(typeof gallery.items)[number]>();
  const [draft, setDraft] = useState<string>();
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [reported, setReported] = useState<Set<string>>(() => new Set());

  async function choose(file: File) {
    setBusy(true);
    setError(undefined);
    try {
      setDraft(await prepareRoomPhoto(file));
    } catch {
      setError(unreadablePhotoMessage);
    } finally {
      setBusy(false);
    }
  }

  async function action(run: () => Promise<boolean>) {
    setBusy(true);
    setError(undefined);
    try {
      await run();
    } catch {
      setError(problemMessage(networkProblem));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!draft) return false;
    const { data, error } = await api.profile.POST('/v1/me/room-photos', {
      body: { jpeg_base64: draft, caption },
    });
    if (!data) {
      setError(
        error?.status === 409
          ? 'В галерее может быть до пяти фото.'
          : error?.status === 422
            ? 'Проверьте фото и уберите контакты из подписи.'
            : problemMessage(error ?? networkProblem),
      );
      return false;
    }
    setDraft(undefined);
    setCaption('');
    gallery.refresh();
    return true;
  }

  async function remove(id: string) {
    const { response, error } = await api.profile.DELETE('/v1/me/room-photos/{photo_id}', {
      params: { path: { photo_id: id } },
    });
    if (!response.ok) {
      setError(problemMessage(error ?? networkProblem));
      return false;
    }
    gallery.refresh();
    return true;
  }

  async function report(id: string, reason: Reason) {
    const { response, error } = await api.profile.POST('/v1/room-photos/{photo_id}/reports', {
      params: { path: { photo_id: id } },
      body: { reason },
    });
    if (!response.ok) {
      setError(problemMessage(error ?? networkProblem));
      return false;
    }
    setReported((current) => new Set(current).add(id));
    return true;
  }

  if (!own && gallery.items.length === 0) return null;
  return (
    <section className="panel stack mb-16">
      <h2>Фото жилья</h2>
      {own && <p className="muted small">До пяти снимков комнаты, кухни или общих зон.</p>}
      {gallery.loading && <p className="muted small">Загружаем фото…</p>}
      {(error ?? gallery.error) && (
        <p className="alert" role="alert">
          {error ?? gallery.error}
        </p>
      )}
      <div className="room-photo-grid">
        {gallery.items.map((photo, index) => (
          <article className="room-photo-card stack stack-tight" key={photo.id}>
            <button
              type="button"
              className="room-photo-button"
              aria-label={photo.caption || `Открыть фото ${index + 1}`}
              onClick={() => {
                setSelected(photo);
                viewer.current?.showModal();
              }}
            >
              <ProfileImage photo={photo.jpeg_base64} className="room-photo-image" />
            </button>
            {photo.caption && <p className="small">{photo.caption}</p>}
            {photo.hidden && <p className="small muted">Скрыто модератором</p>}
            {own ? (
              <button
                type="button"
                className="btn btn-small"
                disabled={busy}
                onClick={() => void action(() => remove(photo.id))}
              >
                Удалить фото
              </button>
            ) : reported.has(photo.id) ? (
              <p className="small muted" role="status">
                Жалоба отправлена
              </p>
            ) : (
              <details>
                <summary>Пожаловаться</summary>
                <div className="stack stack-tight">
                  {roomPhotoReasons.map(([reason, text]) => (
                    <button
                      type="button"
                      className="btn btn-small"
                      key={reason}
                      disabled={busy}
                      onClick={() => void action(() => report(photo.id, reason))}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </article>
        ))}
      </div>
      {own && (
        <>
          <input
            ref={input}
            type="file"
            hidden
            accept="image/*"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void choose(file);
            }}
          />
          {draft ? (
            <div className="stack stack-tight">
              <ProfileImage photo={draft} className="room-photo-preview" />
              <label className="stack stack-tight">
                Подпись к фото
                <input
                  className="input"
                  maxLength={80}
                  value={caption}
                  onChange={(event) => setCaption(event.target.value)}
                  placeholder="Например, комната с окном во двор"
                />
              </label>
              <div className="row">
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={busy}
                  onClick={() => void action(save)}
                >
                  Сохранить фото
                </button>
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDraft(undefined);
                    setCaption('');
                  }}
                >
                  Отмена
                </button>
              </div>
            </div>
          ) : (
            gallery.items.length < 5 && (
              <div>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || gallery.loading}
                  onClick={() => input.current?.click()}
                >
                  Добавить фото
                </button>
              </div>
            )
          )}
        </>
      )}
      <dialog ref={viewer} className="room-photo-viewer" aria-label="Фото жилья">
        {selected && (
          <>
            <ProfileImage photo={selected.jpeg_base64} className="room-photo-full" />
            {selected.caption && <p>{selected.caption}</p>}
          </>
        )}
        <button type="button" className="btn" onClick={() => viewer.current?.close()}>
          Закрыть
        </button>
      </dialog>
    </section>
  );
}
