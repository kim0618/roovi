export interface Env {
  /** 사진 파일 (R2). 공개 주소는 쓰지 않는다 */
  PHOTOS: R2Bucket;
  SUPABASE_URL: string;
  /** 공개용 키(관리자 함수처럼 사용자 토큰으로 부를 때 apikey) */
  SUPABASE_PUBLISHABLE_KEY: string;
  /** 비밀 값: 서비스 키. `wrangler secret put SUPABASE_SECRET_KEY` (로컬은 .dev.vars) */
  SUPABASE_SECRET_KEY: string;
  /** 비밀 값(선택): 예전 방식 프로젝트의 JWT 비밀. 없으면 공개 키 목록(JWKS)으로 확인 */
  SUPABASE_JWT_SECRET?: string;
  /** 비밀 값: 사진 주소 서명 키(긴 무작위 문자열) */
  IMG_SIGN_KEY: string;
  /** 허용할 웹 주소(쉼표). 앱(네이티브)은 Origin이 없어 상관없다 */
  ALLOWED_ORIGINS: string;
  /** 비밀 값(선택): 관리자 웹 주소. 공개 저장소에 주소가 남지 않게 vars가 아닌 비밀 값으로 */
  ADMIN_ORIGIN?: string;
  /** 웹 푸시 VAPID 공개 키(base64url, 앱에도 같은 값이 EXPO_PUBLIC_VAPID_PUBLIC_KEY로 들어간다) */
  VAPID_PUBLIC_KEY?: string;
  /** 비밀 값: 웹 푸시 VAPID 비밀 키(d, base64url). 없으면 푸시를 보내지 않는다 */
  VAPID_PRIVATE_KEY?: string;
  /** 푸시 서비스에 알리는 보내는 쪽 연락처(https 주소 또는 mailto) */
  PUSH_SUBJECT: string;
  /** R2 무료 저장량(바이트). 60/80/90% 단계별 조치의 기준 */
  R2_LIMIT_BYTES: string;
  /** 요청 속도 제한(12/22, 접속 주소마다 1분 한도, Cloudflare 위치마다 따로·대략). 사진 보기용·그 밖의 API용 */
  RL_VIEW?: RateLimit;
  RL_API?: RateLimit;
}

/** Workers Rate Limiting 바인딩 */
export interface RateLimit {
  limit(o: { key: string }): Promise<{ success: boolean }>;
}
