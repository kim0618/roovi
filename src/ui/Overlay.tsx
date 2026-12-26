import { useEffect, useState } from "react";
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useBackToClose } from "@/lib/backClose";
import { closeConfirm, closeSheet, toastLift, useOverlay } from "@/lib/overlay";
import { theme, webSafeBottom } from "@/ui/kit";

const native = Platform.OS !== "web";
const PANEL = theme.dark ? "#232227" : theme.bg;
const RULE = theme.dark ? "rgba(255,255,255,0.08)" : theme.line;

/** 루트에 한 번 붙인다: 토스트 · 확인창 · 내용 창 (화면 틀 안에서만 덮는다) */
export function Overlay() {
  const { toast, confirm, sheet } = useOverlay();
  return (
    <>
      {sheet ? <Panel onClose={closeSheet}>{() => sheet}</Panel> : null}
      {confirm ? (
        <Panel onClose={closeConfirm}>
          {(dismiss) => (
            <>
              <View style={st.ask}>
                <Text style={st.title}>{confirm.title}</Text>
                {confirm.message ? <Text style={st.message}>{confirm.message}</Text> : null}
              </View>
              <View style={{ gap: 8, paddingHorizontal: 16, paddingBottom: 4 }}>
                <Pressable
                  // 창을 닫는 뒤로 기록 되돌리기가 끝난 뒤에 실행(실행이 화면을 옮겨도 취소되지 않게)
                  onPress={() => dismiss(confirm.onYes)}
                  accessibilityRole="button"
                  accessibilityLabel={confirm.yesLabel}
                  style={({ pressed }) => [
                    st.btn,
                    {
                      backgroundColor:
                        confirm.yesLabel === "확인"
                          ? theme.primary
                          : theme.fill,
                    },
                    pressed && { opacity: 0.8 },
                  ]}
                >
                  {/* 지우기·나가기 같은 건 큰 색 덩어리 대신 어두운 버튼에 위험 색 글자 */}
                  <Text
                    style={[
                      st.btnText,
                      confirm.yesLabel !== "확인" && { color: theme.danger },
                    ]}
                  >
                    {confirm.yesLabel}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => dismiss()}
                  accessibilityRole="button"
                  accessibilityLabel="취소"
                  style={({ pressed }) => [st.btn, pressed && { opacity: 0.6 }]}
                >
                  <Text style={[st.btnText, { color: theme.text }]}>취소</Text>
                </Pressable>
              </View>
            </>
          )}
        </Panel>
      ) : null}
      {toast ? <Toast key={toast.id} message={toast.message} /> : null}
    </>
  );
}

/** 아래에서 올라오는 창. 바깥을 누르면 닫힘 */
function Panel({
  children,
  onClose,
}: {
  children: (dismiss: (after?: () => void) => void) => React.ReactNode;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const dismiss = useBackToClose(true, onClose);
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    }).start();
  }, [t]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[st.dim, { opacity: t }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => dismiss()}
          accessibilityLabel="닫기"
        />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          st.panel,
          {
            // 웹은 홈 바 높이를 브라우저가 직접(env) 계산(12/26 아이폰)
            paddingBottom: Platform.OS === 'web' ? webSafeBottom(14, 14) : insets.bottom + 14,
            transform: [
              {
                translateY: t.interpolate({
                  inputRange: [0, 1],
                  outputRange: [260, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={st.grip} />
        {children(dismiss)}
      </Animated.View>
    </View>
  );
}

/** 아래쪽(탭 위)에 잠깐 뜨는 띠 */
function Toast({ message }: { message: string }) {
  const insets = useSafeAreaInsets();
  // 아래 버튼이 있는 화면이면 그 위로 (뜰 때 한 번 잰다)
  const [lift] = useState(() => toastLift());
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence([
      Animated.timing(t, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: native,
      }),
      Animated.delay(1900),
      Animated.timing(t, {
        toValue: 0,
        duration: 220,
        useNativeDriver: native,
      }),
    ]).start();
  }, [t]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityRole="alert"
      style={[
        st.toast,
        {
          bottom: Math.max(insets.bottom + 86, lift + 12),
          opacity: t,
          transform: [
            {
              translateY: t.interpolate({
                inputRange: [0, 1],
                outputRange: [10, 0],
              }),
            },
          ],
        },
      ]}
    >
      <Text style={st.toastText}>{message}</Text>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  dim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  panel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: PANEL,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
  },
  grip: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: RULE,
    marginBottom: 10,
  },
  ask: { gap: 6, paddingHorizontal: 24, paddingTop: 6, paddingBottom: 18 },
  title: {
    color: theme.text,
    fontSize: 16,
    fontWeight: "700",
    lineHeight: 22,
    textAlign: "center",
  },
  message: {
    color: theme.sub,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  btn: {
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  toast: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: 320,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 22,
    backgroundColor: theme.dark ? "#F2F0EC" : "#1C1B1F",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  toastText: {
    color: theme.dark ? "#16161A" : "#fff",
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 20,
  },
});
