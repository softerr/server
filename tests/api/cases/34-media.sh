#!/usr/bin/env bash

test_shared_media_across_users_and_quizzes() (
  set -e
  # Earlier login cases may have exhausted the per-IP Nginx bucket.
  sudo -n systemctl restart nginx
  local admin_email user_email admin_id user_id admin_cookie user_cookie png_file gif_file svg_file private_file answer_file direct_file folder_file large_file thumbnail_file public_file response status shared_id private_id answer_id direct_id folder_id group_id quiz_id history_quiz_id history_question_id public_attempt_id archive manifest count public_file_id public_file_url
  admin_cookie="$(mktemp)"
  user_cookie="$(mktemp)"
  png_file="$(mktemp)"
  gif_file="$(mktemp)"
  svg_file="$(mktemp)"
  private_file="$(mktemp)"
  answer_file="$(mktemp)"
  direct_file="$(mktemp)"
  folder_file="$(mktemp)"
  large_file="$(mktemp)"
  thumbnail_file="$(mktemp)"
  public_file="$(mktemp)"
  archive="$(mktemp)"
  trap 'rm -f "$admin_cookie" "$user_cookie" "$png_file" "$gif_file" "$svg_file" "$private_file" "$answer_file" "$direct_file" "$folder_file" "$large_file" "$thumbnail_file" "$public_file" "$archive"' EXIT

  create_test_identity
  admin_email="$TEST_EMAIL"
  api_request POST /api/auth/signup "$(jq -nc --arg u "$TEST_USERNAME" --arg e "$admin_email" \
    '{username:$u,email:$e,password:"test_password_123"}')"
  assert_status 201
  admin_id="$(json_field_or_empty '.id')"
  fetch_verify_token_for_email "$admin_email"
  api_request GET "/api/auth/verify?token=${TEST_VERIFY_TOKEN}"
  assert_status 200
  test_psql auth "UPDATE public.\"user\" SET approved_at = CURRENT_TIMESTAMP, role = 'admin' WHERE id = ${admin_id};" >/dev/null
  response="$(curl -sS -c "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --arg e "$admin_email" '{email:$e,password:"test_password_123"}')" \
    -w $'\n%{http_code}' "${API_TEST_BASE_URL%/}/api/auth/login")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "admin login failed: ${response}"; return 1; }

  create_test_identity
  user_email="$TEST_EMAIL"
  api_request POST /api/auth/signup "$(jq -nc --arg u "$TEST_USERNAME" --arg e "$user_email" \
    '{username:$u,email:$e,password:"test_password_123"}')"
  assert_status 201
  user_id="$(json_field_or_empty '.id')"
  fetch_verify_token_for_email "$user_email"
  api_request GET "/api/auth/verify?token=${TEST_VERIFY_TOKEN}"
  assert_status 200
  test_psql auth "UPDATE public.\"user\" SET approved_at = CURRENT_TIMESTAMP WHERE id = ${user_id};" >/dev/null
  response="$(curl -sS -c "$user_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --arg e "$user_email" '{email:$e,password:"test_password_123"}')" \
    -w $'\n%{http_code}' "${API_TEST_BASE_URL%/}/api/auth/login")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "user login failed: ${response}"; return 1; }

  printf '%s' '<html><script>alert(1)</script></html>' > "$public_file"
  status="$(curl -sS -o /dev/null -w '%{http_code}' -X POST --data-binary @"$public_file" \
    -H 'X-File-Name: report.html' "${API_TEST_BASE_URL%/}/api/media/files")"
  [[ "$status" == 401 ]] || { fail_test "anonymous public file upload returned HTTP ${status}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X POST --data-binary @"$public_file" \
    -H 'X-File-Name: report.html' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/files")"
  [[ "${response##*$'\n'}" == 201 ]] || { fail_test "public file upload failed: ${response}"; return 1; }
  public_file_id="$(jq -r '.id' <<<"${response%$'\n'*}")"
  public_file_url="$(jq -r '.url' <<<"${response%$'\n'*}")"
  [[ "$public_file_url" =~ ^/files/[a-f0-9]{32}/report\.html$ ]] \
    || { fail_test "invalid public file URL: ${response}"; return 1; }
  response="$(curl -sS -D "$archive" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}${public_file_url}")"
  [[ "${response##*$'\n'}" == 200 && "${response%$'\n'*}" == '<html><script>alert(1)</script></html>' ]] \
    || { fail_test "anonymous public file read failed: ${response}"; return 1; }
  grep -Eiq '^Content-Disposition: attachment' "$archive" \
    || { fail_test 'HTML public file was not sent as an attachment'; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/media/files")"
  jq -e --argjson id "$public_file_id" 'any(.files[]; .id == $id)' <<<"$response" >/dev/null \
    || { fail_test "uploaded file missing from list: ${response}"; return 1; }
  jq -e '.limits.bytes == 1073741824 and .limits.per_file_bytes == 25165824' <<<"$response" >/dev/null \
    || { fail_test "user public file limits are wrong: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" "${API_TEST_BASE_URL%/}/api/media/files")"
  jq -e '.limits.bytes == 10737418240 and .limits.per_file_bytes == 1073741824' <<<"$response" >/dev/null \
    || { fail_test "admin public file limits are wrong: ${response}"; return 1; }
  truncate -s 25165825 "$large_file"
  status="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    --data-binary @"$large_file" -H 'X-File-Name: large.bin' \
    "${API_TEST_BASE_URL%/}/api/media/files")"
  [[ "$status" == 413 ]] || { fail_test "user uploaded public file above 24 MiB: HTTP ${status}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" --data-binary @"$large_file" \
    -H 'X-File-Name: large.bin' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/files")"
  [[ "${response##*$'\n'}" == 201 ]] \
    || { fail_test "admin public file above 24 MiB failed: ${response}"; return 1; }
  local admin_public_id admin_public_url
  admin_public_id="$(jq -r '.id' <<<"${response%$'\n'*}")"
  admin_public_url="$(jq -r '.url' <<<"${response%$'\n'*}")"
  jq -e '.size_bytes == 25165825' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "admin public file size was not stored: ${response}"; return 1; }
  [[ "$(curl -sSI "${API_TEST_BASE_URL%/}${admin_public_url}" | tr -d '\r' \
    | awk 'tolower($1) == "content-length:" {print $2}')" == 25165825 ]] \
    || { fail_test 'admin public file could not be read'; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/files/${admin_public_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "admin public file cleanup failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/files/${public_file_id}")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "another user deleted public file: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/files/${public_file_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "public file deletion failed: ${response}"; return 1; }
  status="$(curl -sS -o /dev/null -w '%{http_code}' "${API_TEST_BASE_URL%/}${public_file_url}")"
  [[ "$status" == 404 ]] || { fail_test "deleted public file remained accessible: HTTP ${status}"; return 1; }

  response="$(curl -sS -b "$user_cookie" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/online-search?q=x")"
  [[ "${response##*$'\n'}" == 400 ]] \
    || { fail_test "short online image query was accepted: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/json' \
    --data '{"id":"https://example.test/image.png"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/import")"
  [[ "${response##*$'\n'}" == 400 ]] \
    || { fail_test "online image import accepted an arbitrary URL: ${response}"; return 1; }

  # A valid 1x1 PNG. Adding trailing bytes creates another valid image hash.
  printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=' | base64 -d > "$png_file"
  printf '%s' "${API_TEST_RUN_ID}" >> "$png_file"
  cp "$png_file" "$private_file"
  printf 'personal' >> "$private_file"
  cp "$private_file" "$answer_file"
  printf 'solution' >> "$answer_file"
  cp "$png_file" "$direct_file"
  printf 'direct-shared' >> "$direct_file"
  cp "$png_file" "$folder_file"
  printf 'folder-shared' >> "$folder_file"

  response="$(curl -sS -b "$user_cookie" -X POST --data-binary @"$direct_file" \
    -H 'X-Image-Name: denied.png' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "user could upload directly to shared media: ${response}"; return 1; }

  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$direct_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}_direct.png" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  direct_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 201 && "$direct_id" =~ ^[0-9]+$ ]] \
    || { fail_test "admin direct shared upload failed: ${response}"; return 1; }
  jq -e --argjson id "$direct_id" '.id == $id and .scope == "shared" and .group_id == null' \
    <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "direct shared image was not ungrouped: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$direct_file" \
    -H 'X-Image-Name: duplicate.png' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "identical shared upload was not reused: ${response}"; return 1; }
  jq -e --argjson id "$direct_id" '.id == $id' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "identical shared upload changed image ID: ${response}"; return 1; }

  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$png_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}_shared.png" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images")"
  status="${response##*$'\n'}"
  shared_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "$status" == 201 && "$shared_id" =~ ^[0-9]+$ ]] \
    || { fail_test "admin personal upload failed: ${response}"; return 1; }
  local image_hash
  image_hash="$(sha256sum "$png_file" | cut -d ' ' -f 1)"
  [[ "$(test_psql media "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'image_blob' AND column_name IN ('content', 'thumbnail_content')")" == 0 ]] \
    || { fail_test 'Image bytes remain in PostgreSQL'; return 1; }
  sudo -n cmp -s "$png_file" "/var/lib/softerr/media/images/${image_hash:0:2}/${image_hash}" \
    || { fail_test 'Uploaded image file does not match its source'; return 1; }
  test_psql media "INSERT INTO public.image_source
      (image_id, source_page, creator, license_name, license_url, attribution)
      VALUES (${shared_id}, 'https://commons.wikimedia.org/wiki/File:Fixture',
        'Fixture creator', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/',
        'Fixture creator / CC BY 4.0');" >/dev/null
  response="$(curl -sS -b "$admin_cookie" "${API_TEST_BASE_URL%/}/api/media/my-images")"
  jq -e --argjson id "$shared_id" --argjson bytes "$(wc -c < "$png_file")" \
    '.usage.count == 1 and any(.images[]; .id == $id and .scope == "personal" and .is_album_art == false
      and .width == 1 and .height == 1 and .size_bytes == $bytes
      and .source.creator == "Fixture creator" and .source.license == "CC BY 4.0")' <<<"$response" >/dev/null \
    || { fail_test "admin personal upload missing from media list: ${response}"; return 1; }

  response="$(curl -sS -b "$user_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}/publish")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "user could publish admin image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}/publish")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "admin publish failed: ${response}"; return 1; }
  jq -e --argjson id "$shared_id" '.id == $id and .scope == "shared"' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "published image ID or scope changed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}/publish")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "published image could be published again: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"unauthorized.png"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "non-admin renamed shared image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"renamed-shared.png"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "admin could not rename shared image: ${response}"; return 1; }
  jq -e '.name == "renamed-shared.png" and .scope == "shared"' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "shared image rename returned wrong image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" "${API_TEST_BASE_URL%/}/api/media/my-images")"
  jq -e --argjson id "$shared_id" '.usage.count == 0 and all(.images[]; .scope == "personal" and .id != $id)' <<<"$response" >/dev/null \
    || { fail_test "shared image remained in admin personal uploads: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/media/my-images")"
  jq -e --argjson id "$shared_id" 'all(.images[]; .id != $id)' <<<"$response" >/dev/null \
    || { fail_test "shared image appears in another user upload list: ${response}"; return 1; }

  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/media/images")"
  jq -e --argjson id "$shared_id" '.usage.count == 0 and .usage.bytes == 0
    and any(.images[]; .id == $id and .scope == "shared")' <<<"$response" >/dev/null \
    || { fail_test "shared image missing or charged to user: ${response}"; return 1; }

  response="$(curl -sS -b "$user_cookie" -X POST --data-binary @"$png_file" \
    -H 'X-Image-Name: copied.png' "${API_TEST_BASE_URL%/}/api/media/images")"
  jq -e --argjson id "$shared_id" '.id == $id and .scope == "shared"' <<<"$response" >/dev/null \
    || { fail_test "identical personal upload did not reuse shared image: ${response}"; return 1; }

  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$private_file" \
    -H 'X-Image-Name: private.png' "${API_TEST_BASE_URL%/}/api/media/images")"
  private_id="$(jq -r '.id // empty' <<<"$response")"
  [[ "$private_id" =~ ^[0-9]+$ ]] || { fail_test "personal upload failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$answer_file" \
    -H 'X-Image-Name: answer.png' "${API_TEST_BASE_URL%/}/api/media/images")"
  answer_id="$(jq -r '.id // empty' <<<"$response")"
  [[ "$answer_id" =~ ^[0-9]+$ && "$answer_id" != "$private_id" ]] \
    || { fail_test "answer image upload failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson a "$private_id" --argjson b "$shared_id" '{image_ids:[$a,$b]}')" \
    "${API_TEST_BASE_URL%/}/api/media/thumbnails")"
  jq -e --argjson a "$private_id" --argjson b "$shared_id" \
    '(.images | map(.id) | sort) == ([$a,$b] | sort) and all(.images[]; .mime_type == "image/png" and (.data | length) > 0)' \
    <<<"$response" >/dev/null || { fail_test "batch thumbnails missing accessible images: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson a "$private_id" --argjson b "$shared_id" '{image_ids:[$a,$b]}')" \
    "${API_TEST_BASE_URL%/}/api/media/thumbnails")"
  jq -e --argjson id "$shared_id" '.images | length == 1 and .[0].id == $id' \
    <<<"$response" >/dev/null || { fail_test "batch thumbnails exposed a private image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"../invalid.png"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "${response##*$'\n'}" == 400 ]] || { fail_test "invalid image filename was accepted: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"unauthorized.png"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "another user renamed personal image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"renamed-private.png"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "owner could not rename personal image: ${response}"; return 1; }
  jq -e '.name == "renamed-private.png" and .scope == "personal"' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "personal image rename returned wrong image: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}/publish")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "user could publish another image: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "another user's image was readable"; return 1; }
  [[ "$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}/thumbnail")" == 404 ]] \
    || { fail_test "another user's thumbnail was readable"; return 1; }

  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/json' \
    --data '{"name":"Not allowed"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/groups")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "user could create a media group: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --arg name "api_test_${API_TEST_RUN_ID}_folder" '{name:$name}')" \
    -w $'\n%{http_code}' "${API_TEST_BASE_URL%/}/api/media/groups")"
  group_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 201 && "$group_id" =~ ^[0-9]+$ ]] \
    || { fail_test "admin could not create media group: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$group_id" '{group_id:$id}')" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}/group")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "user could move shared image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$group_id" '{group_id:$id}')" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}/group")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "private image could be grouped: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$group_id" '{group_id:$id}')" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}/group")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "admin could not group shared image: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/media/groups")"
  jq -e --argjson id "$group_id" '.groups | any(.id == $id and .image_count == 1 and .cover_image_id != null)' <<<"$response" >/dev/null \
    || { fail_test "group not visible to user: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  jq -e --argjson id "$shared_id" --argjson group "$group_id" --argjson bytes "$(wc -c < "$png_file")" \
    '.images | any(.id == $id and .group_id == $group and .width == 1
      and .height == 1 and .size_bytes == $bytes)' <<<"$response" >/dev/null \
    || { fail_test "grouped image not visible to user: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/media/images")"
  jq -e --argjson id "$shared_id" --argjson group "$group_id" '.images | any(.id == $id and .group_id == $group)' <<<"$response" >/dev/null \
    || { fail_test "image library did not include group assignment: ${response}"; return 1; }

  response="$(curl -sS -b "$user_cookie" -X POST --data-binary @"$folder_file" \
    -H 'X-Image-Name: denied.png' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/groups/${group_id}/images")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "user could upload to shared folder: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$folder_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}_folder.png" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/groups/${group_id}/images")"
  folder_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 201 && "$folder_id" =~ ^[0-9]+$ ]] \
    || { fail_test "admin folder upload failed: ${response}"; return 1; }
  jq -e --argjson id "$folder_id" --argjson group "$group_id" \
    '.id == $id and .scope == "shared" and .group_id == $group' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "direct folder upload was not grouped: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST --data-binary @"$folder_file" \
    -H 'X-Image-Name: wrong-folder.png' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  [[ "${response##*$'\n'}" == 409 ]] || { fail_test "duplicate upload moved shared image: ${response}"; return 1; }

  # This admin did not upload the image but can still organize shared media.
  test_psql auth "UPDATE public.\"user\" SET role = 'admin' WHERE id = ${user_id};" >/dev/null
  response="$(curl -sS -b "$user_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data "$(jq -nc --arg name "api_test_${API_TEST_RUN_ID}_renamed_shared.png" '{name:$name}')" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "second admin could not rename shared image: ${response}"; return 1; }
  jq -e --arg name "api_test_${API_TEST_RUN_ID}_renamed_shared.png" '.name == $name and .scope == "shared"' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "second admin image rename returned wrong image: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data "$(jq -nc --arg name "api_test_${API_TEST_RUN_ID}_renamed" '{name:$name}')" \
    -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/groups/${group_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "second admin could not rename group: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/groups/${group_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "second admin could not delete group: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  jq -e --argjson id "$shared_id" '.images | any(.id == $id and .group_id == null)' <<<"$response" >/dev/null \
    || { fail_test "group deletion did not ungroup image: ${response}"; return 1; }
  test_psql auth "UPDATE public.\"user\" SET role = 'user' WHERE id = ${user_id};" >/dev/null

  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/json' \
    --data '{"name":"Shared media test"}' "${API_TEST_BASE_URL%/}/api/quiz/quizzes")"
  quiz_id="$(jq -r '.id // empty' <<<"$response")"
  [[ "$quiz_id" =~ ^[0-9]+$ ]] || { fail_test "quiz creation failed: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$private_id" '{template:"no_answer",prompt:"Private?",config:{image_id:$id}}')" \
    -w $'\n%{http_code}' "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${quiz_id}/questions")"
  [[ "${response##*$'\n'}" == 400 ]] || { fail_test "another user's image was accepted: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}")"
  [[ "${response##*$'\n'}" == 403 ]] || { fail_test "non-admin deleted shared image: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data '{"name":"Image attempt history"}' "${API_TEST_BASE_URL%/}/api/quiz/quizzes")"
  history_quiz_id="$(jq -r '.id // empty' <<<"$response")"
  [[ "$history_quiz_id" =~ ^[0-9]+$ ]] || { fail_test "history quiz creation failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$private_id" '{template:"no_answer",prompt:"Remember this image",config:{image_id:$id}}')" \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/questions")"
  history_question_id="$(jq -r '.id // empty' <<<"$response")"
  [[ "$history_question_id" =~ ^[0-9]+$ ]] || { fail_test "history question creation failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$answer_id" '{template:"number",prompt:"The secret number",config:{answer:"42",answer_image_id:$id}}')" \
    -w $'\n%{http_code}' "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/questions")"
  [[ "${response##*$'\n'}" == 201 ]] || { fail_test "answer image question creation failed: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "private quiz was visible to another user: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/quiz/explore")"
  jq -e --argjson id "$history_quiz_id" '.quizzes | any(.id == $id) | not' <<<"$response" >/dev/null \
    || { fail_test "private quiz appeared in Explore: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"Image attempt history","is_public":true}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  [[ "${response##*$'\n'}" == 200 ]] && jq -e '.is_public == true' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "quiz could not be published: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/quiz/explore")"
  jq -e --argjson id "$history_quiz_id" '.quizzes | any(.id == $id and .is_public == true)' <<<"$response" >/dev/null \
    || { fail_test "published quiz missing from Explore: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "$response" == 404 ]] || { fail_test "player could load a quiz image before starting: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${answer_id}")"
  [[ "$response" == 404 ]] || { fail_test "player could load an answer image before starting: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${answer_id}/thumbnail")"
  [[ "$response" == 404 ]] || { fail_test "player could load an answer thumbnail before starting: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"Hijacked"}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "player could edit a public quiz: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/attempts")"
  public_attempt_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 200 && "$public_attempt_id" =~ ^[0-9]+$ ]] \
    || { fail_test "player could not start a public quiz: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "$response" == 200 ]] || { fail_test "player could not load an image in a reached question: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${answer_id}")"
  [[ "$response" == 404 ]] || { fail_test "player could load an answer image during play: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  jq -e '.play_count == 1' <<<"$response" >/dev/null \
    || { fail_test "player attempt did not count as a play: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"Image attempt history","is_public":false}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "quiz could not be made private: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/quiz/explore")"
  jq -e --argjson id "$history_quiz_id" '.quizzes | any(.id == $id) | not' <<<"$response" >/dev/null \
    || { fail_test "unpublished quiz remained in Explore: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/attempts/${public_attempt_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "player lost an existing attempt: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/attempts/${public_attempt_id}/complete")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "player could not finish an existing attempt: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${answer_id}")"
  [[ "$response" == 404 ]] || { fail_test "hidden answer image was readable after completion: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X PATCH -H 'Content-Type: application/json' \
    --data '{"name":"Image attempt history","show_correct_answers":true}' -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "could not enable answer review: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${answer_id}")"
  [[ "$response" == 200 ]] || { fail_test "permitted answer image was not readable: HTTP ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/attempts")"
  [[ "${response##*$'\n'}" == 404 ]] || { fail_test "player started a new attempt on a private quiz: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X POST -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/attempts")"
  [[ "${response##*$'\n'}" == 200 ]] || { fail_test "image attempt creation failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}/questions/${history_question_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "history question deletion failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "${response##*$'\n'}" == 409 ]] || { fail_test "image used by attempt could be deleted: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson a "$private_id" --argjson b "$answer_id" --argjson c "$shared_id" \
      '{image_ids:[$a,$b,$c]}')" \
    "${API_TEST_BASE_URL%/}/api/media/images/usage")"
  jq -e --argjson a "$private_id" --argjson b "$answer_id" \
    --argjson c "$shared_id" --argjson quiz "$history_quiz_id" \
    '.images as $images | ($images | map(.id)) == [$a,$b,$c]
      and ($images[0].uses | any(.kind == "attempt" and .quiz_id == $quiz))
      and ($images[1].uses | any(.kind == "question" and .quiz_id == $quiz))
      and ($images[2].uses | all(.quiz_id? != $quiz))' <<<"$response" >/dev/null \
    || { fail_test "batch image usage mixed selected images: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$private_id" '{image_ids:[$id]}')" \
    "${API_TEST_BASE_URL%/}/api/media/images/usage")"
  jq -e --argjson id "$history_quiz_id" \
    '.images[0].uses | any(.kind == "attempt" and .quiz_id == $id)' <<<"$response" >/dev/null \
    || { fail_test "saved attempt missing from image usage: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${history_quiz_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "history quiz deletion failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${private_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "personal image deletion failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${answer_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "answer image deletion failed: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$shared_id" '{template:"no_answer",prompt:"Shared?",config:{image_id:$id}}')" \
    -w $'\n%{http_code}' "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${quiz_id}/questions")"
  [[ "${response##*$'\n'}" == 201 ]] || { fail_test "shared image was rejected by quiz: ${response}"; return 1; }

  status="$(curl -sS -b "$user_cookie" -o "$archive" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${quiz_id}/export.zip")"
  [[ "$status" == 200 ]] || { fail_test "ZIP export failed: HTTP ${status}"; return 1; }
  manifest="$(php -r '$zip = new ZipArchive(); if ($zip->open($argv[1]) !== true) exit(1); echo $zip->getFromName("quiz.json");' "$archive")"
  jq -e --argjson id "$shared_id" '.images | any(.id == $id and .source.license == "CC BY 4.0")' <<<"$manifest" >/dev/null \
    || { fail_test 'shared image missing from portable ZIP'; return 1; }
  response="$(curl -sS -b "$user_cookie" -H 'Content-Type: application/zip' \
    --data-binary @"$archive" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/quiz/quizzes/import")"
  [[ "${response##*$'\n'}" == 201 ]] || { fail_test "ZIP import failed: ${response}"; return 1; }
  count="$(test_psql media "SELECT count(*) FROM public.image WHERE owner_auth_user_id = ${user_id};")"
  [[ "$count" == 0 ]] || { fail_test "shared ZIP import charged user storage: ${count}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$shared_id" '{image_ids:[$id]}')" \
    "${API_TEST_BASE_URL%/}/api/media/images/usage")"
  jq -e --argjson id "$quiz_id" \
    '.images[0].uses | any(.kind == "question" and .quiz_id == $id and .question_prompt == "Shared?")' \
    <<<"$response" >/dev/null || { fail_test "quiz question missing from image usage: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}")"
  [[ "${response##*$'\n'}" == 409 ]] || { fail_test "shared image in a quiz was deleted: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}?force=1")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "force delete of referenced shared image failed: ${response}"; return 1; }
  response="$(curl -sS -b "$user_cookie" "${API_TEST_BASE_URL%/}/api/quiz/quizzes/${quiz_id}/questions")"
  jq -e --argjson id "$shared_id" '.questions | any(.config.image_id == $id)' <<<"$response" >/dev/null \
    || { fail_test "force delete removed the quiz image reference: ${response}"; return 1; }
  [[ "$(curl -sS -b "$user_cookie" -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${shared_id}")" == 404 ]] \
    || { fail_test 'force-deleted shared image was still served'; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${direct_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "unused shared image deletion failed: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" "${API_TEST_BASE_URL%/}/api/media/shared-images")"
  jq -e --argjson id "$direct_id" '.images | all(.id != $id)' <<<"$response" >/dev/null \
    || { fail_test "deleted shared image remained listed: ${response}"; return 1; }

  php -r '$image = imagecreatetruecolor(640, 480); imagefilledrectangle($image, 0, 0,
    639, 479, imagecolorallocate($image, 30, 60, 90)); imagepng($image, $argv[1]);' "$large_file"
  truncate -s 6291456 "$large_file"
  response="$(curl -sS -b "$admin_cookie" --data-binary @"$large_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}_large.png" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images")"
  local large_id
  large_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 201 && "$large_id" =~ ^[1-9][0-9]*$ ]] \
    || { fail_test "6 MiB image upload failed: ${response}"; return 1; }
  jq -e '.size_bytes == 6291456' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "6 MiB image size was not stored: ${response}"; return 1; }
  status="$(curl -sS -b "$admin_cookie" -o "$thumbnail_file" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${large_id}/thumbnail")"
  [[ "$status" == 200 && "$(wc -c < "$thumbnail_file")" -lt 32768 ]] \
    || { fail_test "large image thumbnail was not compact: HTTP ${status}"; return 1; }
  php -r '$size = getimagesize($argv[1]); if (!$size || $size[0] !== 320 || $size[1] !== 240) exit(1);' "$thumbnail_file" \
    || { fail_test 'thumbnail was not scaled to 320 by 240 pixels'; return 1; }
  [[ "$(curl -sS -o /dev/null -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${large_id}/thumbnail")" == 401 ]] \
    || { fail_test 'thumbnail was available without authentication'; return 1; }
  local large_hash
  large_hash="$(test_psql media "SELECT b.sha256 FROM public.image i
    JOIN public.image_blob b ON b.id = i.blob_id WHERE i.id = ${large_id};")"
  [[ "$large_hash" =~ ^[a-f0-9]{64}$ ]] || { fail_test 'large image hash is invalid'; return 1; }
  sudo -u www-data rm -f -- "/var/lib/softerr/media/thumbnails/${large_hash:0:2}/${large_hash}"
  test_psql media "UPDATE public.image_blob SET thumbnail_mime_type = NULL
    WHERE id = (SELECT blob_id FROM public.image WHERE id = ${large_id});" >/dev/null
  [[ "$(test_psql media "SELECT has_column_privilege('auth_api', 'public.image_blob',
    'thumbnail_mime_type', 'UPDATE');")" == t ]] \
    || { fail_test 'API role cannot update thumbnail metadata'; return 1; }
  status="$(curl -sS -b "$admin_cookie" -o "$thumbnail_file" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${large_id}/thumbnail")"
  [[ "$status" == 200 && "$(test_psql media "SELECT thumbnail_mime_type IS NOT NULL
    FROM public.image_blob WHERE id = (SELECT blob_id FROM public.image WHERE id = ${large_id});")" == t ]] \
    || { fail_test "existing image thumbnail was not generated: HTTP ${status}"; return 1; }
  truncate -s 6291457 "$large_file"
  status="$(curl -sS -b "$admin_cookie" -o /dev/null -w '%{http_code}' --data-binary @"$large_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}_too-large.png" \
    "${API_TEST_BASE_URL%/}/api/media/images")"
  [[ "$status" == 413 ]] || { fail_test "image above 6 MiB returned HTTP ${status}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${large_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "large image cleanup failed: ${response}"; return 1; }

  # A 640x480 AVIF exercises thumbnail resizing on runners with decode-only support.
  base64 -d > "$large_file" <<'AVIF'
AAAAHGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZgAAAOptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABw
aWN0AAAAAAAAAAAAAAAAAAAAAA5waXRtAAAAAAABAAAAImlsb2MAAAAAREAAAQABAAAAAAEOAAEA
AAAAAAAAMwAAACNpaW5mAAAAAAABAAAAFWluZmUCAAAAAAEAAGF2MDEAAAAAamlwcnAAAABLaXBj
bwAAABNjb2xybmNseAACAAIABoAAAAAMYXYxQ4EEDAAAAAAUaXNwZQAAAAAAAAKAAAAB4AAAABBw
aXhpAAAAAAMICAgAAAAXaXBtYQAAAAAAAAABAAEEgYIDhAAAADttZGF0EgAKBxkmJ/77QhAyJhH8
AAASAAQBxMsxDpv6dXINSX6P3VXyAYX17eRxIJr0i/bJFbXp
AVIF
  response="$(curl -sS -b "$admin_cookie" --data-binary @"$large_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}.avif" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images")"
  [[ "${response##*$'\n'}" == 201 ]] && jq -e \
    '.mime_type == "image/avif" and .width == 640 and .height == 480' <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "AVIF upload failed: ${response}"; return 1; }
  local avif_id
  avif_id="$(jq -er '.id' <<<"${response%$'\n'*}")"
  curl -fsS -b "$admin_cookie" -D "$archive" -o "$thumbnail_file" "${API_TEST_BASE_URL%/}/api/media/images/${avif_id}"
  cmp -s "$large_file" "$thumbnail_file" && grep -Eiq '^Content-Type: image/avif' "$archive" \
    || { fail_test 'Saved AVIF bytes or MIME type changed'; return 1; }
  curl -fsS -b "$admin_cookie" -o "$thumbnail_file" "${API_TEST_BASE_URL%/}/api/media/images/${avif_id}/thumbnail"
  php -r '$size = getimagesize($argv[1]); exit($size && $size["mime"] === "image/webp"
    && $size[0] === 320 && $size[1] === 240 ? 0 : 1);' "$thumbnail_file" \
    || { fail_test 'AVIF thumbnail was not a 320 by 240 WebP'; return 1; }
  curl -fsS -b "$admin_cookie" -X DELETE "${API_TEST_BASE_URL%/}/api/media/images/${avif_id}"

  printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10080 5040"><rect width="10080" height="5040" fill="red"/><!-- %s --></svg>\n' \
    "$API_TEST_RUN_ID" > "$svg_file"
  response="$(curl -sS -b "$admin_cookie" --data-binary @"$svg_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}.svg" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images")"
  local svg_id
  svg_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 201 && "$svg_id" =~ ^[1-9][0-9]*$ ]] \
    || { fail_test "SVG upload failed: ${response}"; return 1; }
  jq -e '.mime_type == "image/svg+xml" and .width == 300 and .height == 150' \
    <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "SVG metadata was not preserved: ${response}"; return 1; }
  status="$(curl -sS -b "$admin_cookie" -D "$archive" -o "$thumbnail_file" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${svg_id}")"
  [[ "$status" == 200 ]] && cmp -s "$svg_file" "$thumbnail_file" \
    || { fail_test 'Saved SVG bytes changed'; return 1; }
  grep -Eiq '^Content-Type: image/svg\+xml' "$archive" \
    || { fail_test 'Saved SVG was served with the wrong MIME type'; return 1; }
  grep -Eiq '^Content-Security-Policy: sandbox;' "$archive" \
    || { fail_test 'Saved SVG was served without sandbox policy'; return 1; }
  status="$(curl -sS -b "$admin_cookie" -o "$thumbnail_file" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${svg_id}/thumbnail")"
  [[ "$status" == 200 ]] && cmp -s "$svg_file" "$thumbnail_file" \
    || { fail_test 'SVG thumbnail was rasterized'; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$svg_id" '{image_ids:[$id]}')" \
    "${API_TEST_BASE_URL%/}/api/media/thumbnails")"
  jq -e '.images == []' <<<"$response" >/dev/null \
    || { fail_test "SVG was included in raster thumbnail batch: ${response}"; return 1; }
  printf '<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"/>' > "$svg_file"
  status="$(curl -sS -b "$admin_cookie" -o /dev/null -w '%{http_code}' --data-binary @"$svg_file" \
    -H 'X-Image-Name: invalid.svg' "${API_TEST_BASE_URL%/}/api/media/images")"
  [[ "$status" == 400 ]] || { fail_test "Unsafe SVG was accepted: HTTP ${status}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${svg_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "SVG cleanup failed: ${response}"; return 1; }

  printf '%s' 'R0lGODlhAgABAIEAAP8AAAAAAAAAAAAAACH5BAAKAAAAIf8LTkVUU0NBUEUyLjADAQAAACwAAAAAAgABAAAIBQABAAgIACH5BAAKAAAAIf8LTkVUU0NBUEUyLjADAQAAACwAAAAAAgABAIEAAP8AAAAAAAAAAAAIBQABAAgIADs=' \
    | base64 -d > "$gif_file"
  response="$(curl -sS -b "$admin_cookie" --data-binary @"$gif_file" \
    -H "X-Image-Name: api_test_${API_TEST_RUN_ID}.gif" -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images")"
  local gif_id
  gif_id="$(jq -r '.id // empty' <<<"${response%$'\n'*}")"
  [[ "${response##*$'\n'}" == 201 && "$gif_id" =~ ^[1-9][0-9]*$ ]] \
    || { fail_test "GIF upload failed: ${response}"; return 1; }
  jq -e '.mime_type == "image/gif" and .width == 2 and .height == 1' \
    <<<"${response%$'\n'*}" >/dev/null \
    || { fail_test "GIF metadata was not preserved: ${response}"; return 1; }
  status="$(curl -sS -b "$admin_cookie" -D "$archive" -o "$thumbnail_file" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${gif_id}")"
  [[ "$status" == 200 ]] && cmp -s "$gif_file" "$thumbnail_file" \
    || { fail_test 'Saved GIF bytes changed'; return 1; }
  grep -Eiq '^Content-Type: image/gif' "$archive" \
    || { fail_test 'Saved GIF was served with the wrong MIME type'; return 1; }
  status="$(curl -sS -b "$admin_cookie" -o "$thumbnail_file" -w '%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${gif_id}/thumbnail")"
  [[ "$status" == 200 ]] && cmp -s "$gif_file" "$thumbnail_file" \
    || { fail_test 'Small GIF thumbnail did not preserve animation'; return 1; }
  response="$(curl -sS -b "$admin_cookie" -H 'Content-Type: application/json' \
    --data "$(jq -nc --argjson id "$gif_id" '{image_ids:[$id]}')" \
    "${API_TEST_BASE_URL%/}/api/media/thumbnails")"
  jq -e --argjson id "$gif_id" 'any(.images[]; .id == $id and .mime_type == "image/gif")' \
    <<<"$response" >/dev/null \
    || { fail_test "GIF thumbnail was missing from batch: ${response}"; return 1; }
  response="$(curl -sS -b "$admin_cookie" -X DELETE -w $'\n%{http_code}' \
    "${API_TEST_BASE_URL%/}/api/media/images/${gif_id}")"
  [[ "${response##*$'\n'}" == 204 ]] || { fail_test "GIF cleanup failed: ${response}"; return 1; }
)

register_test_case test_shared_media_across_users_and_quizzes
