import { View } from 'react-native';

import { getAdmin, resolveReport, setScenario, useQuery } from '@/data/api';
import { formatTime } from '@/lib/day';
import { Btn, confirmAsk, Loading, Notice, Photo, Screen, SectionTitle, T, theme, ToggleRow } from '@/ui/kit';

function Meter({ label, used, limit, unit }: { label: string; used: number; limit: number; unit: string }) {
  const pct = Math.round((used / limit) * 100);
  const color = pct >= 90 ? theme.danger : pct >= 60 ? '#c98a2b' : theme.text;
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T small>{label}</T>
        <T small style={{ color }}>
          {used.toLocaleString()} / {limit.toLocaleString()}
          {unit} · {pct}%
        </T>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.fill }}>
        <View style={{ width: `${Math.min(pct, 100)}%`, height: 6, borderRadius: 3, backgroundColor: color }} />
      </View>
    </View>
  );
}

/** 관리자 화면 (운영자만): 사용량, 제한 전환, 신고 처리 */
export default function Admin() {
  const q = useQuery(getAdmin);
  if (!q.data) return <Screen title="관리자">{<Loading />}</Screen>;
  const { usage, scenario, reports } = q.data;
  const open = reports.filter((r) => r.status === 'open');

  return (
    <Screen title="관리자">
      <SectionTitle>오늘</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          ['가입자', usage.users],
          ['오늘 활성', usage.dau],
          ['활성 룸', usage.activeRooms],
        ].map(([k, v]) => (
          <View key={k} style={{ flex: 1, backgroundColor: theme.fill, borderRadius: 12, padding: 12 }}>
            <T small sub>
              {k}
            </T>
            <T bold style={{ fontSize: 20 }}>
              {v}
            </T>
          </View>
        ))}
      </View>

      <SectionTitle>무료 한도</SectionTitle>
      <Meter label="R2 저장량" used={usage.r2StorageGB} limit={usage.r2StorageLimitGB} unit="GB" />
      <Meter label="Workers 요청 (오늘)" used={usage.workersRequestsToday} limit={usage.workersLimit} unit="" />
      <Meter label="DB 용량" used={usage.dbMB} limit={usage.dbLimitMB} unit="MB" />
      <T small faint>
        60% 경고 · 80% 신규 초대·가입 제한 · 90% 신규 업로드 차단
      </T>

      <SectionTitle>제한 전환</SectionTitle>
      <ToggleRow label="신규 가입·초대 제한" value={scenario.signupLimited} onChange={(v) => setScenario({ signupLimited: v })} />
      <ToggleRow
        label="업로드 전체 중지"
        desc="이미 올라온 사진의 7일 열람은 유지돼요"
        value={scenario.uploadBlocked}
        onChange={(v) => setScenario({ uploadBlocked: v })}
      />

      <SectionTitle>신고 {open.length}건</SectionTitle>
      <Notice>신고된 사진만 볼 수 있어요. 열람할 때마다 기록이 남아요.</Notice>
      {open.length === 0 && (
        <T small faint>
          처리할 신고가 없어요
        </T>
      )}
      {open.map((r) => (
        <View key={r.id} style={{ gap: 8, borderWidth: 1, borderColor: theme.line, borderRadius: 12, padding: 12 }}>
          <T small sub>
            {r.reporter.name} → {r.author?.name} · {formatTime(r.createdAt)}
          </T>
          <T bold>{r.reason}</T>
          {r.post && <Photo uri={r.post.photo} ratio={1} style={{ width: 120 }} />}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn label="문제없음" kind="secondary" style={{ flex: 1 }} onPress={() => resolveReport(r.id, 'keep')} />
            <Btn label="사진 삭제" kind="danger" style={{ flex: 1 }} onPress={() => confirmAsk('이 사진을 삭제할까요?', () => resolveReport(r.id, 'remove'), '삭제')} />
          </View>
          <Btn label={`${r.author?.name}님 이용 정지`} kind="danger" onPress={() => confirmAsk(`${r.author?.name}님의 이용을 정지할까요?\n정지하면 로그인과 업로드가 막혀요.`, () => {}, '정지')} />
        </View>
      ))}
    </Screen>
  );
}
