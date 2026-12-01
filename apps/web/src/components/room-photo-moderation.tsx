'use client';

import { networkProblem, problemMessage, type ProfileSchemas } from '@sozhiteli/api-client';
import { roomPhotoReasons } from '@sozhiteli/api-client/profile-photo';
import { useCallback, useEffect, useState } from 'react';

import { ProfileImage } from './avatar';
import { useApi } from '@/lib/api';

export function RoomPhotoModeration() {
  const api = useApi();
  const [items, setItems] = useState<ProfileSchemas['RoomPhotoReport'][]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (signal?: AbortSignal) =>
      api.profile
        .GET('/v1/admin/room-photo-reports', { signal })
        .then(({ data, error }) => {
          if (signal?.aborted) return;
          if (data) {
            setItems(data.items);
            setError(undefined);
          } else setError(problemMessage(error ?? networkProblem));
        })
        .catch(() => {
          if (!signal?.aborted) setError(problemMessage(networkProblem));
        }),
    [api],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function moderate(id: string, hide: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      const { response, error } = await api.profile.PUT('/v1/admin/room-photo-reports/{photo_id}', {
        params: { path: { photo_id: id } },
        body: { hide },
      });
      if (response.ok) await load();
      else setError(problemMessage(error ?? networkProblem));
    } catch {
      setError(problemMessage(networkProblem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack mb-16">
      <h2>Жалобы на фото жилья</h2>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {!items && !error && <p className="muted">Загружаем жалобы…</p>}
      {items?.length === 0 && <p className="muted">Открытых жалоб нет.</p>}
      <div className="room-photo-grid">
        {items?.map(({ photo, reasons }) => (
          <article className="room-photo-card stack stack-tight" key={photo.id}>
            <ProfileImage photo={photo.jpeg_base64} className="room-photo-image" />
            {photo.caption && <p>{photo.caption}</p>}
            <p className="small muted">
              {reasons
                .map((reason) => roomPhotoReasons.find(([key]) => key === reason)?.[1] ?? reason)
                .join(', ')}
            </p>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => void moderate(photo.id, true)}
            >
              Скрыть фото
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void moderate(photo.id, false)}
            >
              Закрыть жалобы
            </button>
          </article>
        ))}
      </div>
      <div>
        <button type="button" className="btn" disabled={busy} onClick={() => void load()}>
          Обновить
        </button>
      </div>
    </section>
  );
}
