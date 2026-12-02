# Requirements Document

## Introduction

Séance chat lets a student ask questions about one selected Disc and receive answers grounded only in that Disc's Chunks. The application retrieves the top BM25 Chunks, prompts a small in-browser WebLLM model with only those Chunks, streams the answer with citations, and saves the chat history per Disc in IndexedDB. Disc, Chunk, Indexer and Disc_Store are defined in the insert-disc spec and are reused here. Scope is deliberately minimal for a 2-day hackathon.

## Glossary

- **Disc**, **Chunk**, **Indexer**, **Disc_Store**: As defined in the insert-disc spec.
- **Seance_UI**: The chat user interface in src/ui/features/seance.
- **Retriever**: The component in src/core/retrieve that queries the BM25 index of one Disc and returns scored Chunks.
- **LlmBackend**: The interface in src/core/llm that abstracts text generation, with a WebLLM implementation.
- **Llm_Worker**: The Web Worker (src/workers) that runs the WebLLM model off the main thread.
- **Model**: The WebLLM instruction model of about 1 to 2 billion parameters used by the LlmBackend.
- **Top_K**: The constant 5, the maximum number of Chunks the Retriever returns per question.
- **Score_Threshold**: A single named constant in src/core/retrieve; the minimum top BM25 score required to call the LlmBackend.
- **Citation**: A reference to a retrieved Chunk consisting of the source file name and page number.
- **Silent_Reply**: The fixed text "The spirits are silent — your notes don't cover this."
- **Chat_History**: The ordered questions, answers and Citations stored for one Disc.
- **Chat_Store**: The component that persists Chat_History in IndexedDB through src/core/db.

## Requirements

### Requirement 1: Retrieve Chunks

**User Story:** As a student, I want the tutor to find the most relevant passages in my selected disc, so that answers come from my notes.

#### Acceptance Criteria

1. WHEN the student submits a question for a selected Disc, THE Retriever SHALL return at most Top_K Chunks ranked by BM25 score.
2. THE Retriever SHALL return Chunks in descending order of score.
3. THE Retriever SHALL return only Chunks that belong to the selected Disc.
4. FOR ALL questions and Discs, the number of Chunks returned SHALL be at most Top_K, the scores SHALL be non-increasing, and every returned Chunk SHALL belong to the selected Disc (retrieval invariants).
5. IF the question is empty or contains only whitespace, THEN THE Seance_UI SHALL display an error message and THE Retriever SHALL perform no query.

### Requirement 2: Answer Only From Notes

**User Story:** As a student, I want answers based only on my notes, so that I can trust them.

#### Acceptance Criteria

1. WHEN the top score is at least Score_Threshold, THE LlmBackend SHALL receive a prompt containing the question and the text of only the retrieved Chunks.
2. THE LlmBackend prompt SHALL instruct the Model to answer only from the provided Chunks.
3. IF the retrieved Chunks list is empty or the top score is below Score_Threshold, THEN THE Seance_UI SHALL display the Silent_Reply and THE LlmBackend SHALL receive no call.
4. THE Retriever module SHALL define Score_Threshold as one named constant.

### Requirement 3: Cite Sources

**User Story:** As a student, I want to see where each answer came from, so that I can check my notes.

#### Acceptance Criteria

1. WHEN an answer is displayed, THE Seance_UI SHALL display a Citation with file name and page number for each retrieved Chunk used in the prompt.
2. WHEN the student clicks a Citation, THE Seance_UI SHALL display the text of the referenced Chunk.
3. FOR ALL answers, every Citation SHALL reference a Chunk in the retrieved set for that question (citation validity property).

### Requirement 4: Run the Model In Browser

**User Story:** As a student, I want the model to run in my browser, so that my notes stay private and work offline after the first download.

#### Acceptance Criteria

1. THE LlmBackend SHALL expose a generate operation that accepts a prompt and streams text tokens, with WebLLM as its implementation running in the Llm_Worker.
2. THE Model SHALL be an instruction model of about 1 to 2 billion parameters that runs on integrated GPUs.
3. WHEN the Model is not yet cached, THE Seance_UI SHALL display the download size before the download starts.
4. WHILE the Model is downloading, THE Seance_UI SHALL display real download progress as a percentage with the text "Installing from disc 1 of 3".
5. WHEN the Model download completes, THE LlmBackend SHALL cache the Model so that later sessions load without downloading again.
6. THE Seance_UI SHALL send no Chunk text or question text to any network endpoint.
7. IF the Model fails to load or generation fails, THEN THE Seance_UI SHALL display a plain-language error message without stack traces.

### Requirement 5: Require WebGPU

**User Story:** As a student, I want a clear message if my browser cannot run the model, so that I know what to do.

#### Acceptance Criteria

1. IF WebGPU is unavailable, THEN THE Seance_UI SHALL display a themed message stating that Chrome or Edge on desktop is required.
2. IF WebGPU is unavailable, THEN THE Seance_UI SHALL start no Model download.

### Requirement 6: Stream Answer

**User Story:** As a student, I want the answer to appear as it is written, so that the tutor feels responsive.

#### Acceptance Criteria

1. WHILE the LlmBackend is generating, THE Seance_UI SHALL append each received token to the displayed answer.
2. WHILE the LlmBackend is generating, THE Seance_UI SHALL apply a "spirit writing" visual effect to the newest text.
3. WHILE the user preference prefers-reduced-motion is set, THE Seance_UI SHALL apply no animation effect to the streamed text.
4. WHILE the LlmBackend is generating, THE Llm_Worker SHALL keep the main thread responsive.

### Requirement 7: Save Chat History

**User Story:** As a student, I want my chat saved per disc, so that I can return to earlier answers.

#### Acceptance Criteria

1. WHEN an answer is complete or the Silent_Reply is displayed, THE Chat_Store SHALL persist the question, the answer and the Citations in the Chat_History of the selected Disc in IndexedDB.
2. WHEN the student opens a Disc, THE Seance_UI SHALL display the saved Chat_History of that Disc in original order.
3. THE Chat_Store SHALL keep the Chat_History of each Disc separate from that of other Discs.
4. IF persisting the Chat_History fails, THEN THE Seance_UI SHALL display an error message and keep the conversation visible.
5. FOR ALL Chat_History records, saving and then loading SHALL produce an equivalent record (round-trip property).

## Review Additions (these override earlier criteria where they conflict)

### Requirement 0: Open a Disc's Séance
1. WHEN the student clicks a Disc in the My Discs window, THE Seance_UI SHALL open a Séance window for that Disc showing its Chat_History.

### Requirement 2 changes (grounding)
2.1a THE Retriever SHALL remove English stopwords (e.g. what, is, the, of, a, an, how, why, does) from the question before querying; the remaining terms are the Query_Terms.
2.3a IF there are no Query_Terms, OR fewer than half of the distinct Query_Terms occur in the retrieved Chunks, OR the top score is below Score_Threshold, THEN THE Seance_UI SHALL display the Silent_Reply and THE LlmBackend SHALL receive no call.
2.5 THE prompt SHALL instruct the Model that if the provided Chunks do not contain the answer it must reply with exactly the Silent_Reply text.
2.6 FOR ALL questions consisting only of stopwords, THE Seance_UI SHALL display the Silent_Reply (grounding property).

### Requirement 3 change
3.1a Citations SHALL be de-duplicated by file name and page number.

### Requirement 4 change (model choice)
4.2a THE default Model SHALL be the WebLLM prebuilt "Llama-3.2-1B-Instruct-q4f16_1-MLC". IF the GPU lacks the shader-f16 feature, THE LlmBackend SHALL use "Llama-3.2-1B-Instruct-q4f32_1-MLC". The model id SHALL be one named constant.

### Requirement 6 additions
6.5 WHILE waiting for the first token, THE Seance_UI SHALL display a themed "The ghost is thinking…" indicator.
6.6 WHILE the LlmBackend is generating, THE Seance_UI SHALL show a Stop button; WHEN clicked, generation SHALL stop and the partial answer SHALL be kept and saved.