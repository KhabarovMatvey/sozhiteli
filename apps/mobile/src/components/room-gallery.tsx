import {
  networkProblem,
  problemMessage,
  profilePhotoUri,
  unreadablePhotoMessage,
} from '@sozhiteli/api-client';
import { roomPhotoReasons, useRoomPhotoGallery } from '@sozhiteli/api-client/profile-photo';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Field, Loading, Note, Panel, T } from '@/components/ui';
import { useApi } from '@/lib/api';
import { pickRoomPhoto } from '@/lib/prepare-photo';

type Reason = (typeof roomPhotoReasons)[number][0];

export function RoomGallery({ owner }: { owner: string }) {
  const api = useApi();
  const gallery = useRoomPhotoGallery(api.profile, owner);
  const own = owner === 'me';
  const [draft, setDraft] = useState<string>();
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [reporting, setReporting] = useState<string>();
  const [reported, setReported] = useState<Set<string>>(() => new Set());

  async function choose() {
    setError(undefined);
    try {
      const photo = await pickRoomPhoto(() => setBusy(true));
      if (photo) setDraft(photo);
    } catch {
      setError(unreadablePhotoMessage);
    } finally {
      setBusy(false);
    }
  }

  async function action(run: () => Promise<void>) {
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
    if (!draft) return;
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
      return;
    }
    setDraft(undefined);
    setCaption('');
    gallery.refresh();
  }

  async function remove(id: string) {
    const { response, error } = await api.profile.DELETE('/v1/me/room-photos/{photo_id}', {
      params: { path: { photo_id: id } },
    });
    if (response.ok) gallery.refresh();
    else setError(problemMessage(error ?? networkProblem));
  }

  async function report(id: string, reason: Reason) {
    const { response, error } = await api.profile.POST('/v1/room-photos/{photo_id}/reports', {
      params: { path: { photo_id: id } },
      body: { reason },
    });
    if (!response.ok) {
      setError(problemMessage(error ?? networkProblem));
      return;
    }
    setReported((current) => new Set(current).add(id));
    setReporting(undefined);
  }

  if (!own && gallery.items.length === 0) return null;
  return (
    <Panel title="Фото жилья">
      {own && (
        <T muted size={13}>
          До пяти снимков комнаты, кухни или общих зон.
        </T>
      )}
      {gallery.loading && <Loading />}
      {(error ?? gallery.error) && <Note>{error ?? gallery.error}</Note>}
      {gallery.items.length > 0 && (
        <ScrollView horizontal contentContainerStyle={styles.gallery}>
          {gallery.items.map((photo, index) => (
            <View key={photo.id} style={styles.card}>
              <Image
                source={{ uri: profilePhotoUri(photo.jpeg_base64) }}
                style={styles.image}
                resizeMode="contain"
                accessibilityLabel={photo.caption || `Фото жилья ${index + 1}`}
              />
              {photo.caption && <T size={14}>{photo.caption}</T>}
              {photo.hidden && (
                <T muted size={13}>
                  Скрыто модератором
                </T>
              )}
              {own ? (
                <Button
                  title="Удалить фото"
                  disabled={busy}
                  onPress={() => void action(() => remove(photo.id))}
                />
              ) : reported.has(photo.id) ? (
                <T muted size={13}>
                  Жалоба отправлена
                </T>
              ) : (
                <Button title="Пожаловаться" disabled={busy} onPress={() => setReporting(photo.id)} />
              )}
            </View>
          ))}
        </ScrollView>
      )}
      {reporting && (
        <View style={styles.report}>
          <T bold>Причина жалобы</T>
          {roomPhotoReasons.map(([reason, title]) => (
            <Button
              key={reason}
              title={title}
              disabled={busy}
              onPress={() => void action(() => report(reporting, reason))}
            />
          ))}
          <Button title="Отмена" disabled={busy} onPress={() => setReporting(undefined)} />
        </View>
      )}
      {own &&
        (draft ? (
          <View style={styles.report}>
            <Image
              source={{ uri: profilePhotoUri(draft) }}
              style={styles.image}
              resizeMode="contain"
              accessibilityLabel="Предпросмотр фото"
            />
            <Field
              label="Подпись к фото"
              placeholder="Например, кухня"
              maxLength={80}
              value={caption}
              onChangeText={setCaption}
            />
            <Button primary title="Сохранить фото" disabled={busy} onPress={() => void action(save)} />
            <Button
              title="Отмена"
              disabled={busy}
              onPress={() => {
                setDraft(undefined);
                setCaption('');
              }}
            />
          </View>
        ) : (
          gallery.items.length < 5 && (
            <Button title="Добавить фото" disabled={busy || gallery.loading} onPress={() => void choose()} />
          )
        ))}
    </Panel>
  );
}

const styles = StyleSheet.create({
  gallery: { gap: 12 },
  card: { width: 230, gap: 6 },
  image: { width: '100%', height: 165, borderRadius: 12 },
  report: { gap: 8 },
});
