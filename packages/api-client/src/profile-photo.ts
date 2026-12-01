import { useCallback, useEffect, useState } from 'react';

import type { ApiClients, ProfileSchemas } from './index';
import { networkProblem, problemMessage } from './presentation';
import { unreadablePhotoMessage } from './profile-photo-format';

type ProfileApi = ApiClients['profile'];
const lookupLimit = 20;
const ownPhotoPath = '/v1/me/profile/photo';

export const roomPhotoReasons = [
  ['irrelevant', 'На фото другое место'],
  ['inappropriate', 'Недопустимое изображение'],
  ['personal_data', 'На фото личные данные'],
  ['other', 'Другая причина'],
] as const;

export function useRoomPhotoGallery(api: ProfileApi, owner: string | undefined) {
  const [result, setResult] = useState<{
    owner: string;
    items: ProfileSchemas['RoomPhoto'][];
    error?: string;
  }>();
  const [revision, setRevision] = useState(0);
  const current = result?.owner === owner ? result : undefined;
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const request =
      owner === 'me'
        ? api.GET('/v1/me/room-photos', { signal })
        : api.GET('/v1/room-photos/{user_id}', { params: { path: { user_id: owner } }, signal });
    void request
      .then(({ data, error }) => {
        if (!signal.aborted)
          setResult({
            owner,
            items: data?.items ?? [],
            error: data ? undefined : problemMessage(error ?? networkProblem),
          });
      })
      .catch(() => {
        if (!signal.aborted) setResult({ owner, items: [], error: problemMessage(networkProblem) });
      });
    return () => controller.abort();
  }, [api, owner, revision]);
  return {
    items: current?.items ?? [],
    error: current?.error,
    loading: Boolean(owner && !current),
    refresh: () => setRevision((value) => value + 1),
  };
}

export function useProfilePhotos(api: ProfileApi, ids: string[]) {
  const key = [...new Set(ids)].sort().join(',');
  const [result, setResult] = useState<{ api: ProfileApi; key: string; photos: Record<string, string> }>();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const userIds = key.split(',');
    const requests = [];
    for (let offset = 0; offset < userIds.length; offset += lookupLimit) {
      requests.push(
        api
          .POST('/v1/profile-photos/lookup', {
            body: { user_ids: userIds.slice(offset, offset + lookupLimit) },
            signal: controller.signal,
          })
          .then(({ data }) => data?.items ?? [])
          .catch(() => []),
      );
    }
    void Promise.all(requests).then((pages) => {
      if (!controller.signal.aborted) {
        setResult({
          api,
          key,
          photos: Object.fromEntries(pages.flat().map((photo) => [photo.user_id, photo.jpeg_base64])),
        });
      }
    });
    return () => controller.abort();
  }, [api, key]);

  return result?.api === api && result.key === key ? result.photos : {};
}

export function useMyProfilePhoto(api: ProfileApi) {
  const [photo, setPhoto] = useState<string | null>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const { data, error } = await api.GET(ownPhotoPath, { signal });
        if (signal?.aborted) return;
        if (data) setPhoto(data.jpeg_base64);
        else if (error?.code === 'photo_not_found') setPhoto(null);
        else setError(problemMessage(error ?? networkProblem));
      } catch {
        if (!signal?.aborted) setError(problemMessage(networkProblem));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function save(jpeg: string | null) {
    setBusy(true);
    setError(undefined);
    try {
      if (jpeg === null) {
        const { response, error } = await api.DELETE(ownPhotoPath);
        if (!response.ok) {
          setError(problemMessage(error ?? networkProblem));
          return false;
        }
        setPhoto(null);
      } else {
        const { data, error } = await api.PUT(ownPhotoPath, { body: { jpeg_base64: jpeg } });
        if (!data) {
          setError(error?.status === 422 ? unreadablePhotoMessage : problemMessage(error ?? networkProblem));
          return false;
        }
        setPhoto(data.jpeg_base64);
      }
      return true;
    } catch {
      setError(problemMessage(networkProblem));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function reload() {
    setError(undefined);
    setLoading(true);
    void load();
  }

  return { photo, loading, busy, error, save, reload };
}
