<?php
declare(strict_types=1);

header('Content-Type: application/json');

require_once __DIR__ . '/lib/http.php';
require_once __DIR__ . '/lib/backup_lock.php';
requireBackupCaptureReadLock();
require_once __DIR__ . '/lib/url.php';
require_once __DIR__ . '/lib/session.php';
require_once __DIR__ . '/handlers/audio.php';
require_once __DIR__ . '/apps/musico/handlers.php';

$path = apiRequestPath('/api/musico');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$requestUser = currentSessionUser();
if (is_string($path) && preg_match('#^/playlists/([1-9][0-9]*)(?:/|$)#D', $path, $resourceMatch)) {
    $authUser = appAccessUser($requestUser, 'musico', $method !== 'GET', (int) $resourceMatch[1]);
} elseif (is_string($path) && preg_match('#^/tracks/([1-9][0-9]*)(?:/|$)#D', $path, $resourceMatch)) {
    $authUser = musicoTrackAccessUser($requestUser, (int) $resourceMatch[1], $method !== 'GET');
} else {
    $authUser = appAccessUser($requestUser, 'musico', $method !== 'GET');
}

if ($path === '/me') {
    if ($method === 'PUT') handleMusicoMe($authUser);
    respond(405, ['error' => 'Method not allowed']);
}
if ($path === '/changes') {
    if ($method === 'GET') {
        if (($requestUser['api_token_id'] ?? null) !== null
            && tokenOwnerAccess($requestUser, 'musico') === null
            && tokenOwnerResourceIds($requestUser, 'musico') !== []) {
            respond(403, ['error' => 'Change feed requires access to all playlists']);
        }
        handleMusicoChanges($authUser);
    }
    respond(405, ['error' => 'Method not allowed']);
}
if ($path === '/vocal-infer/status') {
    if ($method !== 'GET') respond(405, ['error' => 'Method not allowed']);
    $root = musicoVocalInferenceRoot();
    respond(200, ['fast' => musicoVocalInferenceAvailable($root, 'fast'),
        'cancellable' => true, 'mixer' => true, 'gpuInstalled' => musicoVocalGpuInstalled($root), 'studio' => musicoVocalInferenceAvailable($root, 'studio'),
        'quality' => musicoVocalInferenceAvailable($root, 'quality')]);
}
if ($path === '/vocal-infer/cancel') {
    if ($method === 'POST') handleCancelMusicoVocalInference($authUser);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/vocal-infer/(fast|quality|quality-audio|studio-audio)$#D', $path, $match)) {
    if ($method === 'POST') handleMusicoVocalInference($authUser, $match[1]);
    respond(405, ['error' => 'Method not allowed']);
}
if ($path === '/tracks') {
    if ($method === 'GET') handleListMusicoTracks($authUser);
    if ($method === 'POST') handleUploadMusicoTrack($authUser);
    respond(405, ['error' => 'Method not allowed']);
}
if ($path === '/tracks/order') {
    if ($method === 'PUT') handleSaveMusicoTrackOrder($authUser);
    respond(405, ['error' => 'Method not allowed']);
}
if ($path === '/tracks/from-media') {
    if ($method === 'POST') handleCreateMusicoTrackFromMedia($authUser);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/tracks/([1-9][0-9]*)/file$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'GET') handleStreamMusicoTrack($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/tracks/([1-9][0-9]*)/analysis$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'PUT') handleSaveMusicoTrackAnalysis($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/tracks/([1-9][0-9]*)$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'GET') handleGetMusicoTrack($authUser, $id);
    if ($method === 'DELETE') handleDeleteMusicoTrack($authUser, $id);
    if ($method === 'PATCH') handleUpdateMusicoTrack($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/tracks/([1-9][0-9]*)/listen$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'POST') handleRecordMusicoListen($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/tracks/([1-9][0-9]*)/restore-stats$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'POST') handleRestoreMusicoTrackStats($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
if ($path === '/playlists') {
    if ($method === 'GET') handleListMusicoPlaylists($authUser);
    if ($method === 'POST') handleCreateMusicoPlaylist($authUser);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/playlists/([1-9][0-9]*)/tracks/([1-9][0-9]*)$#D', $path, $match)) {
    $playlistId = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $trackId = filter_var($match[2], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($playlistId === false || $trackId === false) respond(404, ['error' => 'Not found']);
    if ($method === 'DELETE') handleRemoveMusicoPlaylistTrack($authUser, $playlistId, $trackId);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/playlists/([1-9][0-9]*)/tracks$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'POST') handleAddMusicoPlaylistTrack($authUser, $id);
    if ($method === 'PUT') handleReplaceMusicoPlaylistTracks($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
if (is_string($path) && preg_match('#^/playlists/([1-9][0-9]*)$#D', $path, $match)) {
    $id = filter_var($match[1], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) respond(404, ['error' => 'Not found']);
    if ($method === 'GET') handleGetMusicoPlaylist($authUser, $id);
    if ($method === 'PATCH') handleRenameMusicoPlaylist($authUser, $id);
    if ($method === 'DELETE') handleDeleteMusicoPlaylist($authUser, $id);
    respond(405, ['error' => 'Method not allowed']);
}
respond(404, ['error' => 'Not found']);
