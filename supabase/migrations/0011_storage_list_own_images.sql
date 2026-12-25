-- 사진을 바꿀 때 옛 파일을 지울 수 있도록, 본인(아바타)/팀 관리자(로고)가 자기 폴더 파일 목록만 조회할 수 있게 한다.
-- 두 저장소는 공개라서 주소를 아는 사람은 이미 파일을 열 수 있고, 이 정책은 '목록 조회'만 본인 폴더로 제한한다.
create policy avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.can_write_avatar(name));
create policy logos_select on storage.objects for select to authenticated
  using (bucket_id = 'team-logos' and private.can_write_logo(name));
