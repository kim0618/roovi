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
  /** R2 무료 저장량(바이트). 60/80/90% 단계별 조치의 기준 */
  R2_LIMIT_BYTES: string;
}
