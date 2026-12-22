import { Redirect } from 'expo-router';

/** 없는 주소(옛 /admin 포함)는 첫 화면으로. 로그인한 사람은 첫 화면이 다시 룸 목록으로 보낸다 */
export default function NotFound() {
  return <Redirect href="/" />;
}
