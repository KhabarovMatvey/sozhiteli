import { profilePhotoUri, unreadablePhotoMessage } from '@sozhiteli/api-client';
import { useMyProfilePhoto } from '@sozhiteli/api-client/profile-photo';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, Panel, T, useTheme } from '@/components/ui';
import { useApi } from '@/lib/api';
import { loadProfilePhoto, pickPhoto } from '@/lib/prepare-photo';

import { ProfilePhotoCrop } from './profile-photo-crop';

export function ProfilePhotoEditor({ id, name }: { id: string; name: string }) {
  const api = useApi();
  const theme = useTheme();
  const { photo, loading, busy, error, save, reload } = useMyProfilePhoto(api.profile);
  const [draft, setDraft] = useState<Awaited<ReturnType<typeof loadProfilePhoto>>>();
  const [preparing, setPreparing] = useState(false);
  const [selectionError, setSelectionError] = useState<string>();
  const disabled = preparing || loading || busy;

  async function select(uri?: string) {
    setPreparing(true);
    setSelectionError(undefined);
    try {
      const source = uri ?? (await pickPhoto())?.uri;
      if (source) setDraft(await loadProfilePhoto(source));
    } catch {
      setSelectionError(unreadablePhotoMessage);
    } finally {
      setPreparing(false);
    }
  }

  return (
    <Panel title="Фото профиля">
      <View style={styles.preview}>
        <Avatar id={id} name={name} size={68} photo={photo ?? undefined} />
        <View style={styles.description}>
          <T muted size={14}>
            Участники сервиса увидят фото, пока ваша анкета видна в поиске.
          </T>
        </View>
      </View>
      {draft ? (
        <ProfilePhotoCrop
          source={draft}
          busy={busy}
          saveError={error}
          onSave={async (jpeg) => {
            if (await save(jpeg)) setDraft(undefined);
          }}
          onCancel={() => setDraft(undefined)}
        />
      ) : (
        <>
          {photo && (
            <Button
              title="Редактировать кадр"
              disabled={disabled}
              onPress={() => void select(profilePhotoUri(photo))}
            />
          )}
          <Button
            title={preparing ? 'Готовим фото…' : photo ? 'Заменить фото' : 'Выбрать фото'}
            disabled={disabled}
            onPress={() => void select()}
          />
          {photo && <Button title="Удалить фото" disabled={disabled} onPress={() => void save(null)} />}
          {error && photo === undefined && (
            <Button title="Повторить загрузку" disabled={disabled} onPress={reload} />
          )}
        </>
      )}
      {!draft && (selectionError ?? error) && (
        <View accessibilityRole="alert">
          <T color={theme.bad} size={14}>
            {selectionError ?? error}
          </T>
        </View>
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  description: { flex: 1 },
});
