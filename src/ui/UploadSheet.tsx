import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBackToClose } from '@/lib/backClose';
import { choosePhoto, closeUploadSheet, useUploadSheet } from '@/lib/startUpload';
import { theme } from '@/ui/kit';

/**
 * + 를 누르면 + 버튼 바로 위(룸 제목 줄의 + 올리기면 바로 아래)에 뜨는 작은 메뉴 (화면 틀 안에서만 덮는다)
 * 룸에서 눌렀으면 맨 위에 룸 이름 한 줄, 그 아래 [촬영] [앨범에서 고르기] 두 줄. 닫기는 바깥 누르기
 */
export function UploadSheet() {
  const { open } = useUploadSheet();
  if (!open) return null;
  return <Menu />;
}

function Menu() {
  const { roomName, anchor, onRemove } = useUploadSheet();
  const insets = useSafeAreaInsets();
  const dismiss = useBackToClose(true, closeUploadSheet);
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [t]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[st.dim, { opacity: t }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => dismiss()} accessibilityLabel="취소" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          st.menu,
          anchor === 'top' ? { top: insets.top + 50, right: 12 } : anchor === 'avatar' ? { top: insets.top + 196, alignSelf: 'center' } : { bottom: insets.bottom + 72, alignSelf: 'center' },
          { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: anchor ? [-8, 0] : [8, 0] }) }, { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] },
        ]}>
        {roomName && (
          <Text numberOfLines={1} style={st.room}>
            {roomName}
          </Text>
        )}
        <Item icon="camera-outline" label="촬영" onPress={() => choosePhoto(true, dismiss)} />
        <View style={st.rule} />
        <Item icon="images-outline" label="앨범에서 고르기" onPress={() => choosePhoto(false, dismiss)} />
        {onRemove && (
          <>
            <View style={st.rule} />
            <Item icon="trash-outline" label="사진 지우기" danger onPress={() => dismiss(onRemove)} />
          </>
        )}
      </Animated.View>
    </View>
  );
}

function Item({ icon, label, onPress, danger }: { icon: 'camera-outline' | 'images-outline' | 'trash-outline'; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [st.item, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
      <Text style={[st.label, danger && { color: theme.danger }]}>{label}</Text>
      <Ionicons name={icon} size={20} color={danger ? theme.danger : theme.text} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  menu: {
    position: 'absolute',
    width: 228,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: theme.dark ? '#232227' : theme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.dark ? 'rgba(255,255,255,0.1)' : theme.line,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  room: { color: theme.sub, fontSize: 12, fontWeight: '600', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.dark ? 'rgba(255,255,255,0.08)' : theme.line },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 48, paddingHorizontal: 16 },
  label: { color: theme.text, fontSize: 15, fontWeight: '500' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: theme.dark ? 'rgba(255,255,255,0.08)' : theme.line, marginLeft: 16 },
});
