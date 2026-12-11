import { getBlocked, unblockUser, useQuery } from '@/data/api';
import { Avatar, Btn, Empty, Row, Screen } from '@/ui/kit';

/** 차단한 사람 */
export default function Blocked() {
  const q = useQuery(getBlocked);
  return (
    <Screen title="차단한 사람">
      {q.data?.length === 0 && <Empty title="차단한 사람이 없어요" desc="사진 메뉴(···)에서 차단할 수 있어요. 차단하면 그 사람의 사진과 댓글이 보이지 않아요." />}
      {q.data?.map((u) => (
        <Row key={u.id} left={<Avatar user={u} size={32} />} label={u.name} right={<Btn label="차단 해제" kind="text" onPress={() => unblockUser(u.id)} />} />
      ))}
    </Screen>
  );
}
