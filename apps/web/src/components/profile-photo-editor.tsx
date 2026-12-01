'use client';

import { unreadablePhotoMessage } from '@sozhiteli/api-client';
import { useMyProfilePhoto } from '@sozhiteli/api-client/profile-photo';
import { useRef, useState } from 'react';

import { useApi } from '@/lib/api';
import { preparePhoto } from '@/lib/prepare-photo';

import { Avatar } from './avatar';

export function ProfilePhotoEditor({ id, name }: { id: string; name: string }) {
  const api = useApi();
  const { photo, loading, busy, error, save, reload } = useMyProfilePhoto(api.profile);
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [selectionError, setSelectionError] = useState<string>();
  const disabled = preparing || loading || busy;

  async function select(file: File) {
    setPreparing(true);
    setSelectionError(undefined);
    try {
      setDraft(await preparePhoto(file, true));
    } catch {
      setSelectionError(unreadablePhotoMessage);
    } finally {
      setPreparing(false);
    }
  }

  return (
    <section className="panel stack mb-16" aria-labelledby="my-photo-title">
      <h2 id="my-photo-title">Фото профиля</h2>
      <div className="profile-photo-editor">
        <Avatar id={id} name={name} size="l" photo={draft ?? photo ?? undefined} />
        <div className="stack stack-tight">
          <p className="muted small">Участники сервиса увидят фото, пока ваша анкета видна в поиске.</p>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void select(file);
            }}
          />
          <div className="profile-photo-actions">
            {draft ? (
              <>
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={disabled}
                  onClick={async () => {
                    if (await save(draft)) setDraft(undefined);
                  }}
                >
                  {busy ? 'Сохраняем…' : 'Сохранить фото'}
                </button>
                <button className="btn" type="button" disabled={disabled} onClick={() => setDraft(undefined)}>
                  Отмена
                </button>
              </>
            ) : (
              <>
                <button
                  className="btn"
                  type="button"
                  disabled={disabled}
                  onClick={() => fileInput.current?.click()}
                >
                  {preparing ? 'Готовим фото…' : photo ? 'Заменить фото' : 'Выбрать фото'}
                </button>
                {photo && (
                  <button className="btn" type="button" disabled={disabled} onClick={() => void save(null)}>
                    Удалить фото
                  </button>
                )}
                {error && photo === undefined && (
                  <button className="btn" type="button" disabled={disabled} onClick={reload}>
                    Повторить загрузку
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {(selectionError ?? error) && (
        <p className="alert" role="alert">
          {selectionError ?? error}
        </p>
      )}
    </section>
  );
}
