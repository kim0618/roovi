import { NanumPenScript_400Regular } from '@expo-google-fonts/nanum-pen-script/400Regular';
import { useFonts } from 'expo-font';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Align } from '@/data/types';
import { shortLabel, weekdayOf } from '@/lib/day';
import { INK, PAPER, POLA_PHOTO_H, TextShot, Wordmark } from '@/ui/kit';

/**
 * STORY 이미지 (12/14 확정 방향, 근거 docs/08-sns-research.md)
 * - 비율: 9:16(인스타 스토리·릴스 규격). 상세 화면에선 비율 고르기 없음
 * - 장식은 폴라로이드 틀 하나(흰 테두리 + 4:5 사진 + 손글씨 이름). 테이프·꽃 같은 덧장식 없음
 * - 배경은 앱과 같은 검정 계열
 * - 룸 이름·날짜는 아래 띠에, roovi는 그 오른쪽에 작게
 * - 9:16은 인스타 스토리에서 위(계정 표시)·아래(답장 칸)가 가려지므로 비워 둔다
 * - 배치: 1명 크게 / 2~6명 2열(2×2, 2×3) / 7~10명 3열, 줄은 가운데 정렬. 3줄 이상이면 줄끼리 살짝 겹치고 좌우로 어긋나게 쌓아 크기를 지킨다
 */
/** text: 글만 올린 사람(12/24), 사진 칸에 글 카드 */
export type StoryCanvasEntry = { id: string; name: string; photo: string; text?: string; paper?: number; align?: Align };

const HAND = 'NanumPenScript';
// 사진마다 기울기 (같은 STORY는 늘 같은 모양이 나오게 고정 값)
const TILT = [-2, 1.6, 1.2, -1.5, 2, -1, -1.8, 1.3, 2.1, -1.2];
// 사진 높이 = 폭 × 1.25 (4:5): 다른 화면 폴라로이드와 같은 값(kit POLA_PHOTO_H). save.tsx도 같은 값
const PHOTO_H = POLA_PHOTO_H;

/**
 * preview: 앱 안 미리보기. 인스타 스토리에 가려지는 위·아래 자리를 줄여 사진을 키운다(저장 이미지는 preview 없이 그대로 비움)
 * bare + onReady: 앱에서 STORY 이미지를 저장할 때(src/lib/storyShot.tsx). 모서리·테두리 없이 그리고, 글꼴과 사진이 다 뜨면 알린다
 */
export function StoryCanvas({ entries, roomName, date, ratio = 9 / 16, preview = false, bare = false, onReady }: { entries: StoryCanvasEntry[]; roomName: string; date: string; ratio?: number; preview?: boolean; bare?: boolean; onReady?: () => void }) {
  const [fontsLoaded] = useFonts({ [HAND]: NanumPenScript_400Regular });
  const hand = fontsLoaded ? HAND : undefined;
  const n = entries.length;
  const [area, setArea] = useState({ w: 0, h: 0 });
  // 폭 358(휴대폰 화면 기준)을 1로 두고 글자·여백을 비례해서 줄인다
  const [rootW, setRootW] = useState(358);
  const k = rootW / 358;
  const rootH = rootW / ratio;
  const tall = ratio < 0.7;
  const cols = n <= 1 ? 1 : n <= 6 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  // 사람이 많아 3줄 이상이면 줄끼리 살짝 겹쳐 쌓는다(위 줄 이름 칸이 아래 줄 사진 윗부분을 덮음): 높이에 막혀 작아지는 걸 줄인다
  const stack = rows >= 3;
  const OVER = 0.15; // 겹치는 정도 = 폴라로이드 높이의 15%
  const gapX = (cols >= 3 ? -4 : stack ? 6 : 14) * k;
  const gapY = (cols >= 3 ? 8 : 12) * k;
  // 폴라로이드 한 장 = 사진(4:5, 올리기·룸·사진 상세와 같은 비율, 12/24) + 테두리(위·옆 pad, 아래 이름 칸)
  const fit = (w: number) => {
    const pad = Math.max(4 * k, w * 0.05);
    const bottom = Math.max(18 * k, w * 0.2);
    return { w, pad, bottom, h: pad + (w - pad * 2) * PHOTO_H + bottom };
  };
  // 쌓는 줄은 좌우로 6%씩 어긋나고 기울기도 있어, 폭에 맞출 때 그만큼(약 0.2장) 남겨야 양끝이 칸에 잘리지 않는다(12/24 8명에서 잘림)
  let w = n <= 1 ? area.w * 0.78 : (area.w - gapX * (cols - 1)) / (cols + (stack ? 0.2 : 0));
  // 높이에 안 들어가면 줄인다 (폴라로이드 높이 = w × 1.25 + 여백)
  const totalH = (c: { h: number }) => (stack ? c.h * rows - c.h * OVER * (rows - 1) : c.h * rows + gapY * (rows - 1));
  while (w > 0 && totalH(fit(w)) > area.h) w -= 1;
  const card = fit(Math.max(0, w));
  const [loaded, setLoaded] = useState(0);
  const told = useRef(false);
  const ready = fontsLoaded && card.w > 0 && loaded >= entries.filter((e) => !e.text).length;
  useEffect(() => {
    if (!ready || !onReady || told.current) return;
    told.current = true;
    // 사진이 뜬 다음 한 번 더 그려질 틈을 준다
    const t = setTimeout(onReady, 120);
    return () => clearTimeout(t);
  }, [ready, onReady]);
  const grid: StoryCanvasEntry[][] = [];
  for (let i = 0; i < n; i += cols) grid.push(entries.slice(i, i + cols));

  return (
    <View
      onLayout={(e) => setRootW(e.nativeEvent.layout.width || 358)}
      style={[
        st.root,
        bare && { borderRadius: 0, borderWidth: 0 },
        {
          aspectRatio: ratio,
          paddingHorizontal: 20 * k,
          // 인스타 스토리에서 가려지는 자리: 위 약 1/8, 아래 답장 칸
          paddingTop: rootH * (tall && !preview ? 0.12 : 0.05),
          paddingBottom: rootH * (tall && !preview ? 0.1 : 0.04),
          gap: 18 * k,
        },
      ]}>
      <LinearGradient colors={['#1D1A1E', '#111013']} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['rgba(255,240,225,0.06)', 'rgba(255,240,225,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 0.5 }} style={StyleSheet.absoluteFill} />

      <View style={st.area} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {card.w > 0 &&
          grid.map((row, r) => (
            <View key={r} style={{ flexDirection: 'row', justifyContent: 'center', gap: gapX, marginTop: r ? (stack ? -card.h * OVER : gapY) : 0, zIndex: rows - r, transform: stack ? [{ translateX: (r % 2 ? 1 : -1) * card.w * 0.06 }] : undefined }}>
              {row.map((e, c) => {
                const i = r * cols + c;
                return (
                  <View key={e.id} style={[st.polaroid, { width: card.w, padding: card.pad, paddingBottom: 0, shadowRadius: 8 * k, transform: [{ rotate: `${TILT[i % TILT.length]}deg` }] }]}>
                    {e.text ? (
                      <View style={{ width: card.w - card.pad * 2, aspectRatio: 1 / PHOTO_H, overflow: 'hidden' }}>
                        <TextShot text={e.text} paper={e.paper} align={e.align} scale={(card.w - card.pad * 2) / 240} />
                      </View>
                    ) : (
                      <Image source={{ uri: e.photo }} style={{ width: card.w - card.pad * 2, aspectRatio: 1 / PHOTO_H }} contentFit="cover" onLoad={() => setLoaded((v) => v + 1)} onError={() => setLoaded((v) => v + 1)} />
                    )}
                    <View style={{ height: card.bottom, justifyContent: 'center' }}>
                      <Text numberOfLines={1} style={{ fontFamily: hand, color: INK, fontSize: Math.max(15 * k, Math.min(26 * k, card.w * 0.15)) }}>
                        {e.name}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
      </View>

      {/* 아래 띠: 가는 선 + 룸 이름·날짜 + roovi */}
      <View style={{ gap: 10 * k }}>
        <View style={st.rule} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 * k }}>
          <View style={{ flexShrink: 1, gap: 2 * k }}>
            <Text numberOfLines={1} style={[st.room, { fontSize: 22 * k }]}>
              {roomName}
            </Text>
            <Text style={[st.date, { fontSize: 13 * k }]}>
              {shortLabel(date)} {weekdayOf(date)}
            </Text>
          </View>
          <Wordmark size={20 * k} color="#F2EEE8" />
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  root: { width: '100%', borderRadius: 6, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  area: { flex: 1, justifyContent: 'center' },
  polaroid: {
    backgroundColor: PAPER,
    borderRadius: 2,
    shadowColor: '#000000',
    shadowOpacity: 0.5,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  rule: { height: 1, backgroundColor: 'rgba(255,255,255,0.22)' },
  room: { color: '#F2EEE8', fontWeight: '800', letterSpacing: -0.4 },
  date: { color: 'rgba(242,238,232,0.65)', fontWeight: '500', letterSpacing: 0.3 },
});
