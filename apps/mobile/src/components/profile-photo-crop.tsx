import {
  centeredProfilePhoto,
  frameProfilePhoto,
  maxProfilePhotoZoom,
  moveProfilePhoto,
  profilePhotoCrop,
  unreadablePhotoMessage,
} from '@sozhiteli/api-client';
import { useRef, useState } from 'react';
import {
  Image,
  Modal,
  StyleSheet,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { prepareProfilePhoto } from '@/lib/prepare-photo';

import { Button, T, useTheme } from './ui';

type Source = { uri: string; width: number; height: number };

function touchPosition(event: GestureResponderEvent) {
  const [first, second] = event.nativeEvent.touches;
  if (!first) return null;
  if (!second) return { x: first.pageX, y: first.pageY, distance: 0 };
  return {
    x: (first.pageX + second.pageX) / 2,
    y: (first.pageY + second.pageY) / 2,
    distance: Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY),
  };
}

export function ProfilePhotoCrop({
  source,
  busy,
  saveError,
  onSave,
  onCancel,
}: {
  source: Source;
  busy: boolean;
  saveError?: string;
  onSave: (jpeg: string) => Promise<void>;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const size = Math.min(256, windowWidth - 40, windowHeight * 0.4);
  const { uri, width, height } = source;
  const [framing, setFraming] = useState(centeredProfilePhoto);
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState(false);
  const lastTouch = useRef<ReturnType<typeof touchPosition>>(null);
  const disabled = busy || encoding;

  function drag(event: GestureResponderEvent) {
    const previous = lastTouch.current;
    const next = touchPosition(event);
    lastTouch.current = next;
    if (disabled || !previous || !next || Boolean(previous.distance) !== Boolean(next.distance)) return;
    setFraming((current) => {
      const zoom = previous.distance ? (current.zoom * next.distance) / previous.distance : current.zoom;
      const scaled = frameProfilePhoto(width, height, { ...current, zoom });
      return moveProfilePhoto(
        width,
        height,
        scaled,
        (next.x - previous.x) / size,
        (next.y - previous.y) / size,
      );
    });
  }

  function changeZoom(delta: number) {
    setFraming((current) => frameProfilePhoto(width, height, { ...current, zoom: current.zoom + delta }));
  }

  const crop = profilePhotoCrop(width, height, framing);
  const scale = size / crop.width;

  return (
    <Modal
      onRequestClose={() => {
        if (!disabled) onCancel();
      }}
      animationType="fade"
    >
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
        <T bold size={21}>
          Кадр фото профиля
        </T>
        <T muted>Перетащите фото. Масштаб можно изменить кнопками или двумя пальцами.</T>
        <View
          onStartShouldSetResponder={() => !disabled}
          onResponderGrant={(event) => {
            lastTouch.current = touchPosition(event);
          }}
          onResponderMove={drag}
          style={[
            styles.frame,
            { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.soft },
          ]}
          accessibilityLabel="Кадр фото в списке анкет"
        >
          <Image
            source={{ uri }}
            resizeMode="stretch"
            style={{
              position: 'absolute',
              width: width * scale,
              height: height * scale,
              left: -crop.originX * scale,
              top: -crop.originY * scale,
            }}
          />
        </View>
        <View style={styles.zoom}>
          <Button
            title="Уменьшить"
            disabled={disabled || framing.zoom <= 1}
            onPress={() => changeZoom(-0.25)}
          />
          <Button
            title="Увеличить"
            disabled={disabled || framing.zoom >= maxProfilePhotoZoom}
            onPress={() => changeZoom(0.25)}
          />
        </View>
        {(error || saveError) && (
          <View accessibilityRole="alert">
            <T color={theme.bad}>{error ? unreadablePhotoMessage : saveError}</T>
          </View>
        )}
        <Button
          primary
          title={disabled ? 'Сохраняем…' : 'Сохранить фото'}
          disabled={disabled}
          onPress={async () => {
            setEncoding(true);
            setError(false);
            try {
              await onSave(await prepareProfilePhoto(uri, crop));
            } catch {
              setError(true);
            } finally {
              setEncoding(false);
            }
          }}
        />
        <Button title="Отмена" disabled={disabled} onPress={onCancel} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, gap: 12 },
  frame: { alignSelf: 'center', overflow: 'hidden' },
  zoom: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
});
