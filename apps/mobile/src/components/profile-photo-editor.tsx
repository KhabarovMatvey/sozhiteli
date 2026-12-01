import { unreadablePhotoMessage } from '@sozhiteli/api-client';
import { useMyProfilePhoto } from '@sozhiteli/api-client/profile-photo';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, Panel, T, useTheme } from '@/components/ui';
import { useApi } from '@/lib/api';
import { pickPhoto } from '@/lib/prepare-photo';

export function ProfilePhotoEditor({ id, name }: { id: string; name: string }) {
  const api = useApi();
  const theme = useTheme();
  const { photo, loading, busy, error, save, reload } = useMyProfilePhoto(api.profile);
  const [draft, setDraft] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [selectionError, setSelectionError] = useState<string>();
  const disabled = preparing || loading || busy;

  async function select() {
    setSelectionError(undefined);
    try {
      const jpeg = await pickPhoto(true, () => setPreparing(true));
      if (jpeg) setDraft(jpeg);
    } catch {
      setSelectionError(unreadablePhotoMessage);
    } finally {
      setPreparing(false);
    }
  }

  return (
    <Panel title="Фото профиля">
      <View style={styles.preview}>
        <Avatar id={id} name={name} size={68} photo={draft ?? photo ?? undefined} />
        <View style={styles.description}>
          <T muted size={14}>
            Участники сервиса увидят фото, пока ваша анкета видна в поиске.
          </T>
        </View>
      </View>
      {draft ? (
        <>
          <Button
            primary
            title={busy ? 'Сохраняем…' : 'Сохранить фото'}
            disabled={disabled}
            onPress={async () => {
              if (await save(draft)) setDraft(undefined);
            }}
          />
          <Button title="Отмена" disabled={disabled} onPress={() => setDraft(undefined)} />
        </>
      ) : (
        <>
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
      {(selectionError ?? error) && (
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
