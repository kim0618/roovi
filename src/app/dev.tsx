import { Redirect } from 'expo-router';
import { View } from 'react-native';

import { isRemote, signIn, setScenario, useScenario } from '@/data/api';
import { Choice, Notice, notify, Row, Screen, SectionTitle, T, ToggleRow } from '@/ui/kit';
import { current, setDesign, type Mode } from '@/ui/palette';
import { pushOnce } from '@/lib/nav';

const SCREENS: [string, string, string][] = [
  ['시작', '첫 화면 (로그인 전, 카카오·Google 로그인)', '/'],
  ['시작', '로그인 (초대 링크로 들어온 경우)', '/login?invite=abc123'],
  ['시작', '약관 동의·나이 확인', '/onboarding/terms'],
  ['시작', '프로필 설정', '/onboarding/profile'],
  ['룸', '룸 목록 (홈)', '/rooms'],
  ['룸', 'STORY 탭 (마감된 날 모아 보기)', '/stories'],
  ['룸', '룸 만들기', '/room/new'],
  ['룸', '룸 화면: 대학 동기 (활발한 룸, 12/10은 곧 사라짐)', '/room/r1'],
  ['룸', '룸 화면: 주말 러닝 (오늘 중간에 들어옴)', '/room/r4'],
  ['룸', '룸 화면: 우리 가족 (띄엄띄엄)', '/room/r2'],
  ['룸', '룸 화면: 나만의 기록 (개인 룸)', '/room/r3'],
  ['룸', '룸 화면: 제주 여행 (방금 만든 빈 룸)', '/room/r5'],
  ['룸', '룸 화면: 12/10로 바로 이동 (만료 알림에서 들어온 경우)', '/room/r1?date=2026-12-10'],
  ['룸', '초대하기', '/room/r1/invite'],
  ['룸', '초대하기 (방금 룸을 만든 직후)', '/room/r5/invite?fresh=1'],
  ['룸', '룸 설정 (방장)', '/room/r1/settings'],
  ['룸', '룸 설정 (멤버)', '/room/r2/settings'],
  ['초대', '초대받아 들어온 화면 (정상)', '/invite/abc123'],
  ['초대', '초대받아 들어온 화면 (로그인 전, 처음 온 사람)', '/invite/abc123?out=1'],
  ['초대', '초대받아 들어온 화면 (아직 안 들어간 룸: 들어가기 모션)', '/invite/book42'],
  ['초대', '초대받아 들어온 화면 (만료된 링크)', '/invite/expired1'],
  ['초대', '초대받아 들어온 화면 (다 쓴 링크)', '/invite/usedup1'],
  ['초대', '초대받아 들어온 화면 (가득 찬 룸)', '/invite/full1'],
  ['초대', '초대받아 들어온 화면 (없는 링크)', '/invite/nothing'],
  ['기록', '사진 상세 (내 사진)', '/post/p15'],
  ['기록', '사진 상세 (다른 사람 사진)', '/post/p14'],
  ['STORY', 'STORY 이미지 1~10명 미리보기', '/dev-story'],
  ['STORY', 'STORY: 대학 동기 12/15 (3명, 지민 2장)', '/room/r1/story/2026-12-15'],
  ['STORY', '사람 스토리: 대학 동기 지민 (룸 안 얼굴 누르기, 12/26)', '/room/r1/member/jimin'],
  ['STORY', 'STORY: 대학 동기 12/14 (소라가 들어온 날)', '/room/r1/story/2026-12-14'],
  ['STORY', 'STORY: 나만의 기록 12/14 (개인 룸)', '/room/r3/story/2026-12-14'],
  ['기타', '신고', '/report/p14'],
  ['기타', '알림', '/notifications'],
  ['기타', '내 정보', '/me'],
  ['기타', '프로필 수정', '/settings/profile'],
  ['기타', '차단한 사람', '/settings/blocked'],
  ['기타', '알림 설정', '/settings/notifications'],
  ['기타', '7일 안내', '/settings/about-7days'],
  ['기타', '약관·방침', '/settings/legal'],
  ['기타', '계정 삭제', '/settings/delete-account'],
];

/** 개발용: 화면 목록과 상태 전환 */
/** 운영 빌드에서는 주소로 직접 들어와도 첫 화면으로 돌려보낸다(공개 웹에 개발용 화면을 두지 않음) */
export default function DevRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <Dev />;
}

function Dev() {
  const sc = useScenario();
  const groups = [...new Set(SCREENS.map((s) => s[0]))];
  return (
    <Screen title="화면 목록 (개발용)">
      <Notice>
        <T small>가짜 {'"지금"'}은 2026년 12월 16일(수) 오후 9시 30분이에요. 데이터는 새로 고침하면 처음으로 돌아가요.</T>
      </Notice>

      <SectionTitle>화면 모드 (바꾸면 새로 고침)</SectionTitle>
      <T small sub>메인 컬러는 루비로 확정. 기본은 다크, 밝은 화면은 나중에 맞춘다</T>
      <Choice<Mode>
        options={[
          { label: '밝은 화면', value: 'light' },
          { label: '다크모드', value: 'dark' },
        ]}
        value={current.mode}
        onChange={(m) => setDesign({ mode: m })}
      />

      {isRemote && (
        <>
          <SectionTitle>시험 계정 (진짜 서버)</SectionTitle>
          <Choice<number>
            options={[
              { label: 'A', value: 0 },
              { label: 'B', value: 1 },
              { label: 'C', value: 2 },
            ]}
            value={-1}
            onChange={(i) => void signIn(false, i).catch((e: unknown) => notify(e instanceof Error ? e.message : '로그인 실패'))}
          />
        </>
      )}

      <SectionTitle>상태 바꿔 보기</SectionTitle>
      <View>
        <ToggleRow label="로그인한 상태" desc="끄면 홈·초대 화면이 로그인 전 모습으로 바뀌어요" value={sc.signedIn} onChange={(v) => setScenario({ signedIn: v })} />
        <ToggleRow label="새 가입 제한 중" desc="무료 한도 80% 이상일 때" value={sc.signupLimited} onChange={(v) => setScenario({ signupLimited: v })} />
        <ToggleRow label="업로드 차단 중" desc="무료 한도 90% 이상일 때" value={sc.uploadBlocked} onChange={(v) => setScenario({ uploadBlocked: v })} />
        <ToggleRow label="오늘 10장 다 씀" value={sc.dailyLimitReached} onChange={(v) => setScenario({ dailyLimitReached: v })} />
        <ToggleRow label="연결 끊김 (오류 화면)" value={sc.networkError} onChange={(v) => setScenario({ networkError: v })} />
      </View>

      {groups.map((g) => (
        <View key={g}>
          <SectionTitle>{g}</SectionTitle>
          {SCREENS.filter((s) => s[0] === g).map(([, label, href]) => (
            <Row key={href} label={label} onPress={() => {
                // 로그인 전 화면은 로그아웃 상태로 바꿔서 연다
                const out = href === '/' || href.startsWith('/login') || href.includes('out=1');
                setScenario({ signedIn: !out });
                pushOnce(href.replace('?out=1', ''));
              }} />
          ))}
        </View>
      ))}
    </Screen>
  );
}
