<?php
declare(strict_types=1);

function validBankKey(mixed $id): bool
{
    return is_string($id) && preg_match('/^[a-zA-Z0-9_-]{1,64}$/D', $id) === 1;
}

function readAnswerBanks(mixed $banks): array
{
    if (!is_array($banks) || !array_is_list($banks) || count($banks) > 100) {
        respond(400, ['error' => 'A quiz can have up to 100 answer banks']);
    }
    $result = [];
    foreach ($banks as $bank) {
        $id = $bank['id'] ?? null;
        if (!validBankKey($id) || isset($result[$id])) respond(400, ['error' => 'Invalid answer bank ID']);
        $name = questionText($bank['name'] ?? null, 100, 'answer bank name');
        $answers = $bank['answers'] ?? null;
        if (!is_array($answers) || !array_is_list($answers) || count($answers) < 2 || count($answers) > 100) {
            respond(400, ['error' => 'An answer bank needs 2 to 100 answers']);
        }
        $items = [];
        foreach ($answers as $answer) {
            $key = $answer['id'] ?? null;
            if (!validBankKey($key) || isset($items[$key])) respond(400, ['error' => 'Invalid bank answer ID']);
            $items[$key] = ['id' => $key, 'text' => questionText($answer['text'] ?? null, 150, 'bank answer')];
        }
        $result[$id] = ['id' => $id, 'name' => $name, 'answers' => array_values($items)];
    }
    return array_values($result);
}

function bankChoiceOptions(array $bank, mixed $correctIds, mixed $incorrectIds = null, int $errorStatus = 400): array
{
    if (!is_array($correctIds) || !array_is_list($correctIds) || !$correctIds) {
        respond($errorStatus, ['error' => 'Choose the correct answers from the bank']);
    }
    $ids = array_column($bank['answers'], 'id');
    $selected = [];
    foreach ($correctIds as $id) {
        if (!in_array($id, $ids, true) || isset($selected[$id])) {
            respond($errorStatus, ['error' => $errorStatus === 409
                ? 'Change the linked question’s correct answers before removing this answer.'
                : 'Invalid correct answer for this bank']);
        }
        $selected[$id] = true;
    }
    if ($incorrectIds !== null) {
        if (!is_array($incorrectIds) || !array_is_list($incorrectIds)) {
            respond(400, ['error' => 'Choose incorrect answers from the bank']);
        }
        foreach ($incorrectIds as $id) {
            if (!in_array($id, $ids, true) || isset($selected[$id])) {
                respond(400, ['error' => 'Invalid or duplicate incorrect answer for this bank']);
            }
            $selected[$id] = false;
        }
    }
    $options = [];
    foreach ($bank['answers'] as $answer) {
        $id = $answer['id'];
        if ($incorrectIds === null || isset($selected[$id])) {
            $options[] = ['text' => $answer['text'], 'correct' => $selected[$id] ?? false];
        }
    }
    if (count($options) < 2) {
        respond($errorStatus, ['error' => $errorStatus === 409
            ? 'A linked question needs at least two choices. Select a replacement before removing this answer.'
            : 'Select at least two answers to show']);
    }
    return $options;
}

function lockQuizAnswerBanks($db, int $quizId, array $user, ?int $grantOwnerId): array
{
    $result = @pg_query_params($db, 'SELECT q.answer_banks FROM public.quiz q
        JOIN public."user" u ON u.id = q.user_id
        WHERE q.id = $1 AND (u.auth_user_id = $2 OR u.auth_user_id = $3) FOR UPDATE OF q',
        [$quizId, $user['id'], $grantOwnerId]);
    if ($result === false) respond(500, ['error' => 'Could not load quiz']);
    if (!($row = pg_fetch_assoc($result))) respond(404, ['error' => 'Quiz not found']);
    return json_decode($row['answer_banks'], true, 512, JSON_THROW_ON_ERROR);
}

function handleWriteAnswerBank(int $quizId, string $bankId, bool $deleting): never
{
    $user = currentSessionUser();
    $grantOwnerId = quizGrantOwnerId($user, $quizId, true);
    $payload = $deleting ? null : readJsonBody(65536);
    $bank = $deleting ? null : readAnswerBanks([['id' => $bankId, 'name' => $payload['name'] ?? null,
        'answers' => $payload['answers'] ?? null]])[0];
    $db = connectAppDb('quiz');
    $error = ['error' => 'Could not save answer banks'];
    if (@pg_query($db, 'BEGIN') === false) respond(500, $error);
    $banks = array_column(lockQuizAnswerBanks($db, $quizId, $user, $grantOwnerId), null, 'id');
    if ($deleting && !isset($banks[$bankId])) respond(404, ['error' => 'Answer bank not found']);
    if (!$deleting && !isset($banks[$bankId]) && count($banks) >= 100) respond(409, ['error' => 'Quiz has 100 answer banks']);
    $linked = @pg_query_params($db,
        "SELECT id, config FROM public.question WHERE quiz_id = $1 AND config->>'answer_bank_id' = $2 FOR UPDATE",
        [$quizId, $bankId]);
    if ($linked === false) respond(500, $error);
    if ($deleting) {
        if (pg_num_rows($linked)) respond(409, ['error' => 'Unlink this bank from its questions before deleting it.']);
        unset($banks[$bankId]);
    } else {
        $banks[$bankId] = $bank;
        while ($row = pg_fetch_assoc($linked)) {
            $config = json_decode($row['config'], true, 512, JSON_THROW_ON_ERROR);
            if (isset($config['incorrect_answer_ids'])) {
                $config['incorrect_answer_ids'] = array_values(array_intersect(
                    $config['incorrect_answer_ids'], array_column($bank['answers'], 'id')));
            }
            $config['options'] = bankChoiceOptions($bank, $config['correct_answer_ids'], $config['incorrect_answer_ids'] ?? null, 409);
            if (@pg_query_params($db, 'UPDATE public.question SET config = $1::jsonb WHERE id = $2',
                [json_encode($config, JSON_THROW_ON_ERROR), $row['id']]) === false) respond(500, $error);
        }
    }
    $banks = array_values($banks);
    if (@pg_query_params($db, 'UPDATE public.quiz SET answer_banks = $1::jsonb WHERE id = $2',
        [json_encode($banks, JSON_THROW_ON_ERROR), $quizId]) === false || @pg_query($db, 'COMMIT') === false) respond(500, $error);
    respond(200, ['answer_banks' => $banks]);
}
