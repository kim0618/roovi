// 모든 요청을 roovi-worker로 그대로 넘긴다(주소·머리글·본문 그대로). Worker가 사진 주소를 만들 때 이 주소를 쓴다
export const onRequest = ({ request, env }) => env.WORKER.fetch(request);
