'use client';

import { useMyProfilePhoto } from '@sozhiteli/api-client/profile-photo';
import { useRef, useState } from 'react';

import { useApi } from '@/lib/api';

import { Avatar } from './avatar';
import { ProfilePhotoCrop } from './profile-photo-crop';

export function ProfilePhotoEditor({ id, name }: { id: string; name: string }) {
  const api = useApi();
  const { photo, loading, busy, error, save, reload } = useMyProfilePhoto(api.profile);
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<File | string>();
  const disabled = loading || busy;

  return (
    <section className="panel stack mb-16" aria-labelledby="my-photo-title">
      <h2 id="my-photo-title">Фото профиля</h2>
      <div className="profile-photo-editor">
        <Avatar id={id} name={name} size="l" photo={photo ?? undefined} />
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
              if (file) setDraft(file);
            }}
          />
          {draft ? (
            <ProfilePhotoCrop
              source={draft}
              busy={busy}
              onSave={async (jpeg) => {
                if (await save(jpeg)) setDraft(undefined);
              }}
              onCancel={() => setDraft(undefined)}
            />
          ) : (
            <div className="profile-photo-actions">
              {photo && (
                <button className="btn" type="button" disabled={disabled} onClick={() => setDraft(photo)}>
                  Редактировать кадр
                </button>
              )}
              <button
                className="btn"
                type="button"
                disabled={disabled}
                onClick={() => fileInput.current?.click()}
              >
                {photo ? 'Заменить фото' : 'Выбрать фото'}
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
            </div>
          )}
        </div>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
