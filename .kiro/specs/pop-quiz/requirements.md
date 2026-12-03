# Requirements Document

## Introduction

Pop Quiz adds a 5-question quiz to the Séance window. Every question is generated only from the chunks of the disc currently open. In whisper mode (no LLM) the Question_Generator builds fill-in-the-blank questions from sentences that contain high-IDF terms taken from the disc's BM25 index. When the full ghost (WebLLM) is ready, the Question_Generator gives the LLM a numbered list of the disc's sentences and asks for multiple-choice questions as JSON. Each question refers to its source sentence by numeric id, and the code looks up the sentence and its citation from that id. The Question_Generator validates the JSON with zod and falls back to whisper questions if the output is invalid. Each question shows a citation chip, and after the student answers, the Quiz_Screen shows whether the answer was correct together with the source sentence. The End_Screen shows a themed score message and a retry button. Quiz results are saved per disc in a new IndexedDB store, added through a DB version bump with a safe upgrade. The feature works offline, is operable by keyboard, and respects `prefers-reduced-motion`.

Pure logic lives in `src/core/quiz/` (no React, no network). The UI lives in `src/ui/features/quiz/` and follows the GhostOS 95 design rules. Planning constraint: the implementation plan for this spec SHALL contain at most 10 required tasks (optional tasks may be added on top), and this constraint SHALL be kept when the design and the task list are written.

## Glossary

- **Pop_Quiz**: The quiz feature described in this document.
- **Seance_Window**: The Séance chat window in `src/ui/features/seance/`.
- **Pop_Quiz_Button**: The button in the Seance_Window that starts a Quiz_Session.
- **Quiz_Session**: One run of 5 questions on one disc, from first question to End_Screen.
- **Quiz_Screen**: The UI that shows one Question at a time.
- **End_Screen**: The UI shown after the last Question is answered, with the score, the themed message, and the Retry_Button.
- **Retry_Button**: The button on the End_Screen that starts a new Quiz_Session on the same disc.
- **Disc**: A subject collection of notes, as defined in `src/core/disc`.
- **Current_Disc**: The Disc open in the Seance_Window when the Pop_Quiz_Button is activated.
- **Chunk**: A stored text segment of a Disc, with `discId`, `fileName`, `pageNumber` and `text`.
- **BM25_Index**: The per-disc index in `src/core/retrieve` with `docFrequency`, `docCount` and per-chunk `termFrequencies`.
- **Key_Term**: A token from the Current_Disc's BM25_Index that is not in `STOPWORDS`, has at least 4 characters, contains at least one letter, and ranks among the highest IDF values of the index.
- **Source_Sentence**: A clean sentence, produced by the same Markdown cleanup and sentence splitting that whisper answers use, taken from one Chunk of the Current_Disc.
- **Sentence_Catalog**: The list of the Current_Disc's Source_Sentences, built by code from its Chunks, in which each entry holds a Sentence_Id, the Source_Sentence, and the Citation of the Chunk that contains it.
- **Sentence_Id**: The non-negative integer that identifies one entry of the Sentence_Catalog.
- **Question**: One quiz item with a prompt, exactly 4 Choices, one correct Choice, a Source_Sentence, and a Citation.
- **Choice**: One answer option of a Question.
- **Distractor**: A Choice that is not the correct answer, drawn from terms of the Current_Disc.
- **Citation**: The file name and page number of the Chunk a Question came from, as in `Citation` in `src/core/retrieve`. For a ghost Question, the code takes the Citation from the Sentence_Catalog entry of the Question's Sentence_Id.
- **Citation_Chip**: The UI element on a Question that shows its Citation.
- **Question_Generator**: The pure module in `src/core/quiz/` that produces Questions.
- **Whisper_Generator**: The part of the Question_Generator that builds fill-in-the-blank Questions without an LLM.
- **Ghost_Generator**: The part of the Question_Generator that asks the LlmBackend for multiple-choice Questions.
- **LlmBackend**: The interface in `src/core/llm/` with `init` and `generate`.
- **Full_Ghost_Ready**: The state in which the LlmBackend has finished `init` and can generate.
- **Quiz_Schema**: The zod schema that validates the JSON returned by the LlmBackend. Each question in that JSON holds a Sentence_Id, a prompt, 4 Choices and a correct Choice index, and holds no sentence text, file name or page number.
- **Quiz_Result**: A saved record of one finished Quiz_Session: id, discId, score, total, mode (whisper or ghost), and completion time in epoch milliseconds.
- **Quiz_Store**: The IndexedDB object store `quizResults` that holds Quiz_Results, indexed by `discId`.
- **Results_DB**: The `ghost-tutor` IndexedDB database in `src/core/db`.
- **Score_Message**: The themed message on the End_Screen that matches the score band.
- **Quiz_Size**: The number 5, the number of Questions in one Quiz_Session.

## Requirements

### Requirement 1: Start a Pop Quiz from the Séance

**User Story:** As a student, I want a Pop Quiz button in the Séance, so that I can test myself on the disc I am studying.

#### Acceptance Criteria

1. THE Seance_Window SHALL display a Pop_Quiz_Button labelled "Pop Quiz" while a Disc is open.
2. WHEN the student activates the Pop_Quiz_Button, THE Seance_Window SHALL open the Quiz_Screen for the Current_Disc.
3. THE Pop_Quiz_Button SHALL be reachable with the Tab key and activatable with the Enter key and the Space key.
4. WHILE the Seance_Window is generating a chat answer, THE Seance_Window SHALL disable the Pop_Quiz_Button and expose the reason through its accessible description.
5. WHILE the Question_Generator prepares the Questions, THE Quiz_Screen SHALL show the loading copy "The ghost is writing your quiz…" and SHALL show the progress text "Question N of M" only after the Questions are ready.
6. WHEN the student closes the Quiz_Screen before the End_Screen, THE Seance_Window SHALL return to the conversation without saving a Quiz_Result.

### Requirement 2: Generate Questions only from the current disc

**User Story:** As a student, I want quiz questions built only from my own notes on this disc, so that the quiz tests what I am actually studying.

#### Acceptance Criteria

1. WHEN a Quiz_Session starts, THE Question_Generator SHALL read only the Chunks whose `discId` equals the Current_Disc id and the BM25_Index of the Current_Disc.
2. THE Question_Generator SHALL produce Questions whose Choices, Source_Sentence and Citation are all taken from Chunks of the Current_Disc, and THE Whisper_Generator SHALL additionally take the whole prompt text from Chunks of the Current_Disc. The prompt wording of a ghost Question is written by the LlmBackend and is not required to consist of Current_Disc words.
3. THE Question_Generator SHALL produce a Quiz_Session of exactly Quiz_Size Questions when at least Quiz_Size valid Questions can be built.
4. THE Question_Generator SHALL give every Question in one Quiz_Session a distinct Source_Sentence.
5. THE Whisper_Generator SHALL finish generating a full Quiz_Session within 200 ms for the demo disc (`public/demo/biology.md`) when run on the main thread.
6. THE Question_Generator SHALL make no network request.
7. FOR ALL Questions produced by the Whisper_Generator from a Disc, every word of the Question prompt, Choices and Source_Sentence that is not part of the Question template text SHALL occur in the text of a Chunk of that Disc, and no word SHALL come from a Chunk of another Disc (cross-disc isolation property).
8. FOR ALL pairs of Discs with disjoint vocabularies, a Quiz_Session generated for the first Disc by the Whisper_Generator or the Ghost_Generator SHALL contain no Key_Term, Distractor, Choice, Source_Sentence or Citation that occurs only in the second Disc, and every Choice and Source_Sentence of a ghost Question SHALL occur in a Chunk of the first Disc (cross-disc isolation property).

### Requirement 3: Whisper-mode fill-in-the-blank questions

**User Story:** As a student without a GPU or internet, I want fill-in-the-blank questions that work without the AI model, so that I can still practise offline.

#### Acceptance Criteria

1. WHEN the Full_Ghost_Ready state is not met, THE Quiz_Session SHALL use the Whisper_Generator.
2. THE Whisper_Generator SHALL rank the terms of the BM25_Index by IDF, computed from `docFrequency` and `docCount`, and treat the highest-ranked terms that qualify as Key_Terms as candidate answers.
3. THE Whisper_Generator SHALL select, for each Question, a Source_Sentence that contains at least one Key_Term as a whole token.
4. THE Whisper_Generator SHALL replace exactly one occurrence of the chosen Key_Term in the Source_Sentence with a blank marker "_____" to form the Question prompt.
5. THE Whisper_Generator SHALL set the correct Choice to the exact token that was blanked.
6. THE Whisper_Generator SHALL build the 3 Distractors from other Key_Terms or terms of the Current_Disc vocabulary that do not satisfy `termsMatch` with the correct answer and do not occur in the Source_Sentence.
7. THE Whisper_Generator SHALL present exactly 4 Choices per Question in an order that places the correct Choice at a varying position.
8. THE Whisper_Generator SHALL attach to each Question the Citation of the Chunk that contains the Source_Sentence.
9. THE Whisper_Generator SHALL return the same Questions for the same Disc content and the same random seed.
10. FOR ALL Questions produced by the Whisper_Generator, the correct Choice SHALL occur as a token in the text of the Chunk named by the Question's Citation (answer-in-source property).
11. FOR ALL Questions produced by the Question_Generator, the 4 Choices SHALL be pairwise distinct after lower-casing, and none of them SHALL be an empty string (unique-choices property).
12. FOR ALL Questions produced by the Whisper_Generator, replacing the blank marker in the prompt with the correct Choice SHALL reproduce the Source_Sentence (blank round-trip property).

### Requirement 4: Full-ghost multiple-choice questions

**User Story:** As a student with the full ghost loaded, I want richer multiple-choice questions, so that the quiz reads more naturally than blanks.

#### Acceptance Criteria

1. WHILE the Full_Ghost_Ready state is met, WHEN a Quiz_Session starts, THE Ghost_Generator SHALL ask the LlmBackend for multiple-choice Questions using a prompt that lists the Sentence_Catalog of the Current_Disc with one Sentence_Id per Source_Sentence, contains no text of another Disc, and instructs the model to answer only in JSON that refers to sentences by Sentence_Id and not by sentence text.
2. WHEN the LlmBackend returns text, THE Ghost_Generator SHALL extract the JSON, sanitize it, and validate it with the Quiz_Schema.
3. THE Quiz_Schema SHALL require, for each question, a `sentenceId` that is a non-negative integer, a non-empty prompt, exactly 4 Choices, and a `correctIndex` from 0 to 3.
4. WHEN the JSON is valid, THE Ghost_Generator SHALL accept a Question only if the `sentenceId` exists in the Sentence_Catalog, the correct Choice occurs in the Chunk of that Sentence_Catalog entry either as an exact token or through `termsMatch`, and the 4 Choices are pairwise distinct after lower-casing. THE Ghost_Generator SHALL take the Source_Sentence and the Citation of the accepted Question from the Sentence_Catalog entry of the `sentenceId`.
5. IF the LlmBackend output is not valid JSON, fails the Quiz_Schema, or yields fewer valid Questions than Quiz_Size, THEN THE Question_Generator SHALL fill the missing Questions with Questions from the Whisper_Generator and keep the valid ghost Questions.
6. IF the LlmBackend throws an error or does not return within 60 seconds, THEN THE Question_Generator SHALL use the Whisper_Generator for the whole Quiz_Session without showing an error that blocks the quiz.
   WHILE the Ghost_Generator waits for the LlmBackend, THE Quiz_Screen SHALL show, next to the Stop control, the seconds elapsed out of the 60-second limit (for example "12 / 60 s") and the number of characters of generated output received so far.
7. WHEN the student activates a Stop control while the LlmBackend is generating, THE Ghost_Generator SHALL abort the generation and THE Question_Generator SHALL use the Whisper_Generator for the Quiz_Session.
8. THE Quiz_Screen SHALL show a status line that names the mode in use ("Whisper mode" or "Full ghost") for the Quiz_Session.
9. FOR ALL strings that do not satisfy the Quiz_Schema, THE Ghost_Generator SHALL return an invalid-output result and SHALL NOT throw an exception (validation error-condition property).
10. FOR ALL valid Quiz_Schema objects that contain a `sentenceId`, serializing then parsing then validating SHALL produce an equivalent object (schema round-trip property).

### Requirement 5: Handling discs with too little text

**User Story:** As a student with a small disc, I want a clear message when a quiz cannot be built, so that I know what to do next.

#### Acceptance Criteria

1. IF the Current_Disc has no Chunks or no BM25_Index, THEN THE Quiz_Screen SHALL display the message "This disc has no notes to quiz yet. Add a file to the disc and try again." and SHALL offer a Close control.
2. IF the Question_Generator can build fewer than Quiz_Size valid Questions but at least 1, THEN THE Quiz_Session SHALL run with the number of Questions that were built and THE Quiz_Screen SHALL state the number ("This disc has material for 3 questions.").
3. IF the Question_Generator can build 0 valid Questions, THEN THE Quiz_Screen SHALL display the message "The spirits cannot find enough in these notes to ask a question. Add more notes to the disc and try again." and SHALL NOT create a Quiz_Result.
4. WHERE the Current_Disc vocabulary has fewer than 3 usable Distractors for a Key_Term, THE Whisper_Generator SHALL skip that Key_Term and try the next-ranked Key_Term.
5. IF Chunk data cannot be read from the Results_DB, THEN THE Quiz_Screen SHALL display a message that states the quiz could not load the notes and tells the student to close the window and reopen the disc.
6. FOR ALL Discs, THE Question_Generator SHALL return between 0 and Quiz_Size Questions and SHALL NOT return a Question with fewer than 4 Choices (bounds property).

### Requirement 6: Question display and answering

**User Story:** As a student, I want each question to show where it came from and to tell me whether I was right, so that I can check my notes.

#### Acceptance Criteria

1. THE Quiz_Screen SHALL display for each Question the prompt, the 4 Choices, a progress indicator in the form "Question N of M", and a Citation_Chip.
2. THE Citation_Chip SHALL show the file name and page number of the Question's Citation.
3. WHEN the student selects a Choice, THE Quiz_Screen SHALL lock the Choices and display "Correct" or "Wrong" as text, not by color alone.
4. WHEN the student selects a Choice, THE Quiz_Screen SHALL display the Source_Sentence with the answer term emphasized and, for a wrong answer, state the correct Choice.
5. WHEN the student selects a Choice, THE Quiz_Screen SHALL show a "Next" control, or a "See score" control after the last Question.
6. WHEN the student activates the "Next" control, THE Quiz_Screen SHALL display the next Question and move keyboard focus to the Question prompt.
7. THE Quiz_Screen SHALL accept only one answer per Question.
8. WHEN the student presses a number key from 1 to 4 while a Question is unanswered, THE Quiz_Screen SHALL select the Choice with that number.

### Requirement 7: End screen and scoring

**User Story:** As a student, I want a score with a themed message and a retry option, so that quizzing feels rewarding and repeatable.

#### Acceptance Criteria

1. WHEN the last Question is answered and the student activates "See score", THE End_Screen SHALL display the score in the form "S/N — message", where S is the number of correct answers and N is the number of Questions in the Quiz_Session.
2. THE End_Screen SHALL choose the Score_Message by the ratio S/N: for a ratio of 1, "the spirits are delighted"; for a ratio of at least 0.8 and less than 1, "the spirits are pleased"; for a ratio of at least 0.5 and less than 0.8, "the spirits are patient"; for a ratio below 0.5, "the spirits are restless".
3. FOR ALL values of S and N with 0 ≤ S ≤ N and N ≥ 1, THE scoring function SHALL return exactly one Score_Message (total-function property).
4. FOR ALL Quiz_Sessions, the score S SHALL equal the number of Questions answered with the correct Choice and SHALL satisfy 0 ≤ S ≤ N (score-bounds property).
5. WHEN the student activates the Retry_Button, THE Quiz_Session SHALL start a new Quiz_Session on the Current_Disc with a new random seed, using the mode that is current at that moment.
6. THE End_Screen SHALL offer a Close control that returns the student to the Seance_Window.
7. WHEN the End_Screen appears, THE End_Screen SHALL move keyboard focus to the score heading.

### Requirement 8: Persist quiz results per disc

**User Story:** As a student, I want my quiz results saved on my device, so that I can see my progress on each disc.

#### Acceptance Criteria

1. THE Results_DB SHALL have a version greater than 2, and THE `DB_VERSION` constant SHALL be 3.
2. WHEN the Results_DB upgrades from a version below 3, THE upgrade function SHALL create the Quiz_Store with key path `id` and an index `discId`, only if the Quiz_Store does not yet exist.
3. WHEN the Results_DB upgrades from version 1 or 2 to version 3, THE upgrade function SHALL leave the data in the `discs`, `chunks`, `indexes` and `chatHistory` stores unchanged.
4. WHEN a fresh install opens the Results_DB, THE upgrade function SHALL create all stores, including the Quiz_Store.
5. WHEN a Quiz_Session reaches the End_Screen, THE Quiz_Screen SHALL save one Quiz_Result with the Current_Disc id, the score, the number of Questions, the mode, and the completion time.
6. THE Quiz_Store SHALL hold the Quiz_Results of each Disc under that Disc's id only.
7. WHEN the End_Screen is displayed, THE End_Screen SHALL show the best score and the number of earlier attempts for the Current_Disc, read from the Quiz_Store.
8. IF saving a Quiz_Result fails, THEN THE End_Screen SHALL still display the score and SHALL display the message "Your score could not be saved. Free some storage space and take the quiz again." 
9. THE Quiz_Result data SHALL stay on the device and SHALL NOT be sent to any server.
10. FOR ALL Quiz_Results saved for a Disc, reading the results of that Disc SHALL return the saved record (write-read round-trip property).
11. WHERE a Quiz_Result is read from the Quiz_Store, THE reader SHALL validate it with a zod schema and SHALL ignore records that fail validation.

### Requirement 9: Delete quiz results with the disc

**User Story:** As a student, I want deleting a disc to remove its quiz results, so that no data of the disc remains.

#### Acceptance Criteria

1. WHEN `deleteDisc` removes a Disc, THE `deleteDisc` function SHALL delete all Quiz_Results of that Disc from the Quiz_Store in the same transaction that deletes the Disc, its Chunks, its BM25_Index and its chat history.
2. IF any delete in that transaction fails, THEN THE `deleteDisc` function SHALL abort the transaction and leave the Disc, its Quiz_Results and all related data in place.
3. WHEN `deleteDisc` removes a Disc, THE `deleteDisc` function SHALL leave the Quiz_Results of other Discs unchanged.
4. FOR ALL sets of Quiz_Results across several Discs, after `deleteDisc` on one Disc, the Quiz_Store SHALL contain no record with that Disc's id and SHALL contain every record of the other Discs (delete-isolation property).

### Requirement 10: Accessibility and reduced motion

**User Story:** As a student who uses a keyboard or a screen reader, or who is sensitive to motion, I want the quiz to be fully usable, so that the spooky theme never gets in my way.

#### Acceptance Criteria

1. THE Quiz_Screen SHALL be operable with the keyboard alone: Tab and Shift+Tab move between Choices and controls, Enter and Space activate the focused control, and Escape closes the Quiz_Screen.
2. THE Quiz_Screen SHALL show a visible focus ring on every interactive element.
3. THE Quiz_Screen SHALL expose the Choices as a radio group labelled by the Question prompt.
4. WHEN a Question is answered, THE Quiz_Screen SHALL announce "Correct" or "Wrong" and the Source_Sentence through an `aria-live="polite"` region.
5. WHILE the student has set `prefers-reduced-motion: reduce`, THE Quiz_Screen SHALL display no animation, including the GhostMascot mood changes, the transitions between Questions and the score reveal.
6. THE Quiz_Screen SHALL use only the design tokens from `src/ui/theme/tokens.css`, and every text and background pair SHALL meet a contrast ratio of at least 4.5:1 (WCAG AA).
7. WHERE the viewport width is below 768px, THE Quiz_Screen SHALL fill the Seance_Window as a full-screen sheet with Choices that have a touch target of at least 44px in height.
8. WHILE the Quiz_Screen is open, THE Quiz_Screen SHALL keep the Choices, the Source_Sentence and the controls inside a single scrolling area, so that the page does not scroll.
9. WHEN the Quiz_Screen is shown on a 1366×768 viewport, THE Quiz_Screen SHALL show a Question, its 4 Choices and the Next control without horizontal scrolling.
10. THE Quiz_Screen SHALL show the Quiz_Screen's loading state with themed copy ("The ghost is writing your quiz…") and, while the Ghost_Generator waits for the LlmBackend, a visible Stop control with the progress numbers from criterion 4.6.

### Requirement 11: Offline and private operation

**User Story:** As a student with unreliable internet, I want the quiz to work offline and keep my data private, so that I can study anywhere.

#### Acceptance Criteria

1. WHILE the device has no network connection, THE Pop_Quiz SHALL generate, run and save a Quiz_Session in whisper mode.
2. THE `src/core/quiz` module SHALL import no React module and SHALL make no network call.
3. THE Pop_Quiz SHALL send no Chunk text, Question or Quiz_Result to any remote service, analytics endpoint or log.
4. WHEN the Full_Ghost_Ready state is not met, THE Pop_Quiz_Button SHALL remain enabled and THE Quiz_Screen SHALL start in whisper mode without waiting for a model download.
5. THE Pop_Quiz SHALL load the Quiz_Screen code lazily so that the initial bundle does not grow by the Quiz_Screen code.

### Requirement 12: Verification

**User Story:** As a maintainer, I want unit and property tests for the quiz logic, so that grounding and isolation are guaranteed by tests.

#### Acceptance Criteria

1. THE `tests/` directory SHALL contain unit tests for every exported pure function of `src/core/quiz`.
2. THE `tests/` directory SHALL contain `fast-check` property tests, in files that end in `.prop.test.ts`, for the answer-in-source, unique-choices, cross-disc isolation, blank round-trip, Quiz_Schema round-trip, score-bounds and delete-isolation properties.
3. EACH property test SHALL run at least 100 generated cases.
4. THE `tests/` directory SHALL contain a test that opens a version 2 database with data, upgrades it to version 3, and verifies that the existing data is unchanged and the Quiz_Store exists.
5. THE Playwright flow that opens the demo disc, starts a Pop Quiz in whisper mode, answers 5 Questions with the keyboard, and sees the End_Screen SHALL be run through the Playwright MCP against the dev server or the live site (https://ghost-tutor.vercel.app/), and a pass of that run is the acceptance check for this requirement.
6. WHERE running the flow as a Playwright test in the repository is feasible, THE project SHALL also contain that flow as a Playwright test in `e2e/`.
