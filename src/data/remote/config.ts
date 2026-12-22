/**
 * 서버 연결 설정. `.env`의 EXPO_PUBLIC_* 값이 있으면 진짜 서버(Supabase·Worker)를 쓰고,
 * 없으면 지금처럼 가짜 데이터(mock.ts)로 돈다. 비밀 키(service_role)는 여기에 절대 넣지 않는다(Worker에만).
 */
export const SUPABASE_URL: string = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
/** 공개용 키(publishable/anon). 공개돼도 되는 키이고 실제 보호는 RLS가 한다 */
export const SUPABASE_KEY: string = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';
/** 사진 올리기·보기를 맡는 Cloudflare Worker 주소 (끝에 / 없이) */
export const WORKER_URL: string = (process.env.EXPO_PUBLIC_WORKER_URL ?? '').replace(/\/+$/, '');
/** 개발 전용 시험 계정 로그인(A·B·C). 운영 빌드에는 넣지 않는다: "이메일:비밀번호" 쉼표로 */
export const DEV_LOGINS: string = __DEV__ ? (process.env.EXPO_PUBLIC_DEV_LOGINS ?? '') : '';

export const REMOTE = !!(SUPABASE_URL && SUPABASE_KEY && WORKER_URL);

/** 구글·카카오 로그인(웹)에 쓰는 공개 값. 구글 OAuth 클라이언트 ID, 카카오 REST API 키(앱 키, 시크릿 아님) */
export const GOOGLE_CLIENT_ID: string = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '';
export const KAKAO_REST_KEY: string = process.env.EXPO_PUBLIC_KAKAO_REST_KEY ?? '';
