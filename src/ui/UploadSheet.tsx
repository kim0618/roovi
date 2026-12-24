import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBackToClose } from '@/lib/backClose';
import { choosePhoto, closeUploadSheet, useUploadSheet, type AnchorRect } from '@/lib/startUpload';
import { theme } from '@/ui/kit';

/**
 * + 를 누르면 + 버튼 바로 위(룸 제목 줄의 + 올리기면 바로 아래)에 뜨는 작은 메뉴 (화면 틀 안에서만 덮는다)
 * 룸 밖(룸 목록·아래 탭)에서 룸을 정해 열었으면 맨 위에 룸 이름 한 줄(룸 안에서는 이미 아는 룸이라 뺌), 그 아래 [촬영] [앨범에서 고르기] [글만 쓰기](새로 올릴 때만, 12/24). 닫기는 바깥 누르기
 */
export function UploadSheet() {
  const { open } = useUploadSheet();
  if (!open) return null;
  return <Menu />;
}

function Menu() {
  const { roomName, anchor, onRemove, onText } = useUploadSheet();
  const insets = useSafeAreaInsets();
  const dismiss = useBackToClose(true, closeUploadSheet);
  const [t] = useState(() => new Animated.Value(0));
  // 버튼 위치로 열면: 이 덮개(앱 칸)의 창 기준 위치를 재서 빼야 넓은 화면 가운데 칸에서도 버튼 아래에 붙는다
  const boxRef = useRef<ComponentRef<typeof View>>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number } | null>(null);
  const rect = typeof anchor === 'object' ? anchor : null;
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [t]);
  return (
    <View ref={boxRef} style={StyleSheet.absoluteFill} onLayout={() => boxRef.current?.measureInWindow((x, y, w) => setBox({ x, y, w }))}>
      <Animated.View style={[st.dim, { opacity: t }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => dismiss()} accessibilityLabel="취소" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          st.menu,
          rect ? (box ? place(rect, box) : { opacity: 0 }) : anchor === 'top' ? { top: insets.top + 50, right: 12 } : anchor === 'avatar' ? { top: insets.top + 196, alignSelf: 'center' } : { bottom: insets.bottom + 72, alignSelf: 'center' },
          (!rect || box) && { opacity: t },
          { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: anchor ? [-8, 0] : [8, 0] }) }, { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] },
        ]}>
        {roomName && (
          <Text numberOfLines={1} style={st.room}>
            {roomName}
          </Text>
        )}
        <Item icon="camera-outline" label="촬영" onPress={() => choosePhoto(true, dismiss)} />
        <View style={st.rule} />
        <Item icon="images-outline" label="앨범에서 고르기" onPress={() => choosePhoto(false, dismiss)} />
        {onText && (
          <>
            <View style={st.rule} />
            <Item icon="create-outline" label="글만 쓰기" onPress={() => dismiss(onText)} />
          </>
        )}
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

/** 누른 칸 기준 메뉴 자리(덮개 기준 좌표) */
function place(rect: AnchorRect, box: { x: number; y: number; w: number }) {
  if (rect.align === 'center') return { top: rect.y + rect.h + 10 - box.y, left: Math.max(12, Math.min(box.w - MENU_W - 12, rect.x + rect.w / 2 - MENU_W / 2 - box.x)) };
  if (rect.align === 'beside') {
    const left = rect.x + rect.w + 10 - box.x;
    const width = Math.min(MENU_W, box.w - left - 12);
    if (width >= 176) return { top: rect.y - box.y, left, width };
    return { top: rect.y + rect.h + 8 - box.y, left: Math.max(12, rect.x - box.x) };
  }
  return { top: rect.y + rect.h + 8 - box.y, right: Math.max(12, box.x + box.w - (rect.x + rect.w)) };
}

function Item({ icon, label, onPress, danger }: { icon: 'camera-outline' | 'images-outline' | 'create-outline' | 'trash-outline'; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [st.item, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
      <Text style={[st.label, danger && { color: theme.danger }]}>{label}</Text>
      <Ionicons name={icon} size={20} color={danger ? theme.danger : theme.text} />
    </Pressable>
  );
}

const MENU_W = 228;

const st = StyleSheet.create({
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  menu: {
    position: 'absolute',
    width: MENU_W,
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
