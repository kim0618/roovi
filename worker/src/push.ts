// 1분마다(크론) 아직 안 보낸 알림을 꺼내 기기로 보낸다. 문구는 앱 알림 탭(src/data/remote noteOf)과 같은 말투.
// 같은 기기·같은 룸·같은 종류는 한 번에 묶는다(사진 9장을 올려도 알림 하나).
import type { Env } from './env';
import { serviceRpc } from './supabase';
import { sendPush, type PushSub } from './webpush';

type Row = PushSub & {
  id: string;
  user_id: string;
  kind: 'new_post' | 'reaction' | 'comment' | 'expiring' | 'joined' | 'comment_like';
  room_id: string;
  room_name: string;
  post_id: string | null;
  actor_name: string | null;
  record_date: string | null;
  emoji: string | null;
  comment: string | null;
  /** 글만 올린 게시물이면 false(12/24) */
  has_photo: boolean | null;
};
export type PushMessage = { title: string; body: string; url: string; tag: string };

/** 묶인 알림 하나의 문구(제목 = 룸 이름) */
export function messageOf(group: Row[]): PushMessage {
  const n = group[0];
  const actor = n.actor_name ?? '누군가';
  const actors = [...new Set(group.map((g) => g.actor_name ?? '누군가'))];
  const who = actors.length > 1 ? `${actor}님 외 ${actors.length - 1}명이` : `${actor}님이`;
  const tag = `${n.kind}-${n.room_id}`;
  const room = `/room/${n.room_id}`;
  // 글만 올린 게시물은 "글", 섞이면 "사진·글"(12/24)
  const texts = group.filter((g) => g.has_photo === false).length;
  const thing = texts === 0 ? '사진' : texts === group.length ? '글' : '사진·글';
  if (n.kind === 'new_post') {
    const body =
      thing === '글'
        ? group.length > 1 ? `${who} 글 ${group.length}개를 남겼어요` : `${who} 글을 남겼어요`
        : group.length > 1 ? `${who} ${thing} ${group.length}${thing === '사진' ? '장' : '개'}을 올렸어요` : `${who} 사진을 올렸어요`;
    return { title: n.room_name, body, url: group.length > 1 || !n.post_id ? room : `/post/${n.post_id}`, tag };
  }
  if (n.kind === 'reaction') {
    const mine = thing === '글' ? '내 글에' : '내 사진에';
    const body = group.length > 1 ? `${who} ${mine} 반응을 남겼어요` : n.emoji ? `${who} ${mine} ${n.emoji}를 남겼어요` : `${who} ${mine} 반응을 남겼어요`;
    return { title: n.room_name, body, url: n.post_id ? `/post/${n.post_id}` : room, tag };
  }
  if (n.kind === 'comment') {
    const last = group[group.length - 1];
    const text = last.comment ? `: ${last.comment.length > 60 ? last.comment.slice(0, 60) + '…' : last.comment}` : '';
    // 앞에 오는 이름은 따온 댓글을 쓴 사람(12/22 시험: "민호님 외 2명이 … : 지수 댓글"처럼 이름과 댓글 주인이 달랐다)
    const lead = last.actor_name ?? '누군가';
    const whoC = actors.length > 1 ? `${lead}님 외 ${actors.length - 1}명이` : `${lead}님이`;
    const body = group.length > 1 ? `${whoC} 댓글 ${group.length}개를 남겼어요${text}` : `${whoC} 댓글을 남겼어요${text}`;
    return { title: n.room_name, body, url: last.post_id ? `/post/${last.post_id}` : room, tag };
  }
  // 댓글 하트(12/28): "OO님이 내 댓글을 좋아해요: 댓글", 여러 개면 "OO님 외 N명이 내 댓글을 좋아해요"
  if (n.kind === 'comment_like') {
    const text = group.length === 1 && n.comment ? `: ${n.comment.length > 60 ? n.comment.slice(0, 60) + '…' : n.comment}` : '';
    const posts = new Set(group.map((g) => g.post_id));
    return { title: n.room_name, body: `${who} 내 댓글을 좋아해요${text}`, url: posts.size === 1 && n.post_id ? `/post/${n.post_id}` : room, tag };
  }
  if (n.kind === 'joined') return { title: n.room_name, body: `${who} 들어왔어요`, url: room, tag };
  // expiring
  const d = n.record_date ?? '';
  return {
    title: n.room_name,
    body: `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} 사진이 내일 새벽 4시에 사라져요`,
    url: d ? `${room}?date=${d}` : room,
    tag: `${tag}-${d}`,
  };
}

export async function sendPending(env: Env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return;
  const rows = await serviceRpc<Row[]>(env, 'push_pending');
  if (!rows.length) return;
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.endpoint} ${r.room_id} ${r.kind} ${r.kind === 'expiring' ? r.record_date : ''}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.PUSH_SUBJECT };
  const gone: string[] = [];
  let sent = 0;
  let failed = 0;
  const list = [...groups.values()];
  for (let i = 0; i < list.length; i += 20) {
    await Promise.all(
      list.slice(i, i + 20).map(async (g) => {
        const msg = messageOf(g);
        try {
          const status = await sendPush(g[0], msg, vapid, { topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) });
          if (status === 404 || status === 410) gone.push(g[0].endpoint);
          else if (status >= 200 && status < 300) sent++;
          else failed++;
        } catch {
          failed++;
        }
      }),
    );
  }
  if (gone.length) await serviceRpc(env, 'push_drop', { p_endpoints: [...new Set(gone)] });
  // 기록에는 숫자만(주소·내용을 남기지 않는다)
  console.log('push', { sent, failed, gone: gone.length });
}
