<?php
declare(strict_types=1);

require __DIR__ . '/../server/questions.php';
require __DIR__ . '/../server/answer_banks.php';
require __DIR__ . '/../server/attempt_presentation.php';

function respond(int $status, array $body): never
{
    throw new DomainException($body['error'], $status);
}

function check(bool $ok, string $message): void
{
    if (!$ok) throw new RuntimeException($message);
}

function rejects(int $status, callable $call): void
{
    try {
        $call();
    } catch (DomainException $e) {
        check($e->getCode() === $status, $e->getMessage());
        return;
    }
    throw new RuntimeException('Expected an invalid bank or selection to be rejected');
}

$bank = ['id' => 'colors', 'name' => 'Colors', 'answers' => [
    ['id' => 'r', 'text' => 'Red'], ['id' => 'b', 'text' => 'Blue'], ['id' => 'g', 'text' => 'Green'],
]];
$banks = readAnswerBanks([$bank, ['id' => 'other'] + $bank]);
$question = static fn ($template, $correct) => ['template' => $template, 'prompt' => 'Pick a color',
    'config' => ['answer_bank_id' => 'colors', 'correct_answer_ids' => $correct]];
[, , $json] = readQuestionFields($question('one_choice', ['b']), $banks);
$first = json_decode($json, true);
[, , $json] = readQuestionFields($question('multiple_choice', ['r', 'g']), $banks);
$second = json_decode($json, true);
check(gradeAttemptAnswer('one_choice', $first, ['selected' => [1]], 1), 'Wrong single choice');
check(gradeAttemptAnswer('multiple_choice', $second, ['selected' => [0, 2]], 2), 'Wrong multiple choices');
$visible = playQuestionConfig('multiple_choice', $second, 2, false, true);
check(!isset($visible['correct_answer_ids']) && !isset($visible['answer_bank_id'])
    && !isset($visible['options'][0]['correct']), 'Player received answer key');

$subset = $question('one_choice', ['g']);
$subset['config']['incorrect_answer_ids'] = ['b'];
[, , $json] = readQuestionFields($subset, $banks);
$filtered = json_decode($json, true);
check($filtered['incorrect_answer_ids'] === ['b'] && $filtered['options'] === [
    ['text' => 'Blue', 'correct' => false], ['text' => 'Green', 'correct' => true],
], 'Did not preserve the selected incorrect answer and bank order');
check(gradeAttemptAnswer('one_choice', $filtered, ['selected' => [1]], 1), 'Wrong grade for filtered choices');
$visible = playQuestionConfig('one_choice', $filtered, 1, false);
check(!isset($visible['incorrect_answer_ids']) && count($visible['options']) === 2, 'Incorrect selection leaked');
foreach ([['g'], ['b', 'b'], ['unknown'], [], 'b'] as $invalid) {
    $subset['config']['incorrect_answer_ids'] = $invalid;
    rejects(400, fn () => readQuestionFields($subset, $banks));
}
$onlyCorrect = $question('multiple_choice', ['r', 'g']);
$onlyCorrect['config']['incorrect_answer_ids'] = [];
[, , $json] = readQuestionFields($onlyCorrect, $banks);
check(count(json_decode($json, true)['options']) === 2, 'Explicit empty selection was lost');

$bank['answers'] = [['id' => 'b', 'text' => 'Navy'], ['id' => 'g', 'text' => 'Green'], ['id' => 'r', 'text' => 'Red']];
check(bankChoiceOptions($bank, $first['correct_answer_ids'])[0] === ['text' => 'Navy', 'correct' => true],
    'Renaming or moving an answer lost its selection');
rejects(400, fn () => readQuestionFields($question('one_choice', ['b', 'r']), $banks));
rejects(400, fn () => readQuestionFields($question('multiple_choice', ['x']), $banks));
rejects(400, fn () => readQuestionFields($question('one_choice', ['r']), []));
rejects(400, fn () => readQuestionFields($question('number', ['r']), $banks));
rejects(400, fn () => readAnswerBanks([$bank, $bank]));
array_pop($bank['answers']);
rejects(409, fn () => bankChoiceOptions($bank, $second['correct_answer_ids'], null, 409));
echo "Answer bank checks passed.\n";
