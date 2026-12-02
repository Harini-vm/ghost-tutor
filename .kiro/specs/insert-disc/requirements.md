# Requirements Document

## Introduction

Insert Disc lets a student create a subject "disc" and add PDF, Markdown or plain-text notes. The application parses the files in the browser, splits the text into overlapping chunks that keep page numbers for citations, builds a BM25 keyword index in a Web Worker, and stores everything in IndexedDB so the tutor can use the notes fully offline. Scope is deliberately minimal for a 2-day hackathon.

## Glossary

- **Ingest_Service**: The module in src/core/ingest that parses files and produces chunks.
- **Disc_Store**: The module in src/core/disc and src/core/db that creates, reads and persists discs, chunks and indexes in IndexedDB.
- **Parser**: The component of the Ingest_Service that extracts text and page numbers from a file. PDF files use pdfjs-dist.
- **Chunker**: The component of the Ingest_Service that splits page text into chunks.
- **Indexer**: The component in src/core/retrieve that builds a BM25 keyword index for a disc.
- **Index_Worker**: The Web Worker (src/workers) that runs ingestion and indexing off the main thread.
- **Insert_Disc_UI**: The user interface in src/ui/features/insert-disc.
- **Disc**: A named collection of a subject, source files, chunks and one BM25 index.
- **Chunk**: A text segment with a source file, a page number and its character offset in the page text.
- **Supported_File**: A file with extension .pdf, .md or .txt, matched case-insensitively (for example, .PDF is a Supported_File).
- **Disc_Size_Limit**: 50 MB (52,428,800 bytes) of total source file size per Disc.
- **Max_Chunk_Size**: 800 characters, the target and upper bound for Chunk text length.
- **Chunk_Overlap**: 100 characters shared between consecutive Chunks of the same page.

## Requirements

### Requirement 1: Create Disc

**User Story:** As a student, I want to create a disc with a name and subject, so that I can organize my notes by topic.

#### Acceptance Criteria

1. WHEN the student submits a name and a subject, THE Disc_Store SHALL create a Disc with a unique identifier and persist the Disc.
2. IF the name or the subject is empty or contains only whitespace, THEN THE Insert_Disc_UI SHALL display an error message and THE Disc_Store SHALL create no Disc.
3. WHEN the application is reloaded, THE Disc_Store SHALL return every previously created Disc with its name and subject unchanged.

### Requirement 2: Add Files

**User Story:** As a student, I want to add PDF, Markdown and text files to a disc, so that the tutor can learn from my notes.

#### Acceptance Criteria

1. WHEN the student selects files, THE Insert_Disc_UI SHALL accept files with the extensions .pdf, .md and .txt, matching the extensions case-insensitively (for example, THE Insert_Disc_UI SHALL accept report.PDF).
2. IF a selected file has an extension other than .pdf, .md or .txt (compared case-insensitively), THEN THE Insert_Disc_UI SHALL display an error message naming the file and listing the supported formats, and THE Ingest_Service SHALL skip that file.
3. IF adding the selected files would make the total source size of the Disc exceed the Disc_Size_Limit, THEN THE Insert_Disc_UI SHALL reject the files and display the current size and the limit.
4. WHEN a file is added successfully, THE Disc_Store SHALL record the file name and size in the Disc.

### Requirement 3: Parse Notes

**User Story:** As a student, I want my notes parsed in the browser with page numbers, so that the tutor can cite where an answer came from.

#### Acceptance Criteria

1. WHEN a PDF file is ingested, THE Parser SHALL extract text per page using pdfjs-dist and record the 1-based page number for each page.
2. WHEN a .md or .txt file is ingested, THE Parser SHALL read the file as UTF-8 text and assign page number 1 to the text.
3. THE Parser SHALL process files without sending file content to any network endpoint.
4. WHEN a page contains no extractable text, THE Parser SHALL omit that page from the output.

### Requirement 4: Chunk Text

**User Story:** As a student, I want the text split into sensible chunks, so that the tutor can retrieve relevant passages.

#### Acceptance Criteria

1. WHEN page text is provided, THE Chunker SHALL split the text into Chunks with a target length of 800 characters and an overlap of up to 100 characters between consecutive Chunks of the same page.
2. THE Chunker SHALL end each Chunk on a word boundary, EXCEPT when a single word is longer than Max_Chunk_Size, in which case THE Chunker SHALL split that word at Max_Chunk_Size.
3. THE Chunker SHALL produce Chunks whose text length is at most Max_Chunk_Size.
4. WHEN a Chunk contains only whitespace, THE Chunker SHALL drop that Chunk.
5. THE Chunker SHALL store with each Chunk the page number of the page the Chunk text came from.
6. FOR ALL page texts, each Chunk SHALL record its start offset, and the page text sliced from that offset for the Chunk's length SHALL equal the Chunk text; together the Chunks SHALL cover every non-whitespace character of the page text (reconstruction property).
7. FOR ALL Chunks produced from a document, THE Chunker SHALL assign a page number that exists in the source document (page validity property).
8. FOR ALL page texts, every Chunk produced SHALL be non-empty and no longer than Max_Chunk_Size (size bound property).

### Requirement 5: Build Keyword Index

**User Story:** As a student, I want a keyword index built for each disc, so that the tutor can find relevant passages offline.

#### Acceptance Criteria

1. WHEN the Chunks of a Disc are produced, THE Indexer SHALL build a BM25 keyword index over the Chunks of that Disc.
2. WHILE the Index_Worker is performing parsing, chunking or indexing, THE main thread SHALL remain responsive (guaranteed only during those periods).
3. WHEN a query term occurs in a Chunk of an indexed Disc, THE Indexer SHALL return that Chunk with a score greater than zero.
4. THE Indexer SHALL keep the index of each Disc separate from the indexes of other Discs.
5. FOR ALL indexes, serializing and then deserializing the index SHALL produce an index that returns the same ranked results for the same query (round-trip property).

### Requirement 6: Show Ingestion Progress

**User Story:** As a student, I want to see real progress as a disc drive reading, so that I know how far ingestion has come.

#### Acceptance Criteria

1. WHILE ingestion is running, THE Insert_Disc_UI SHALL display a disc-drive reading animation and a percentage of completed work.
2. WHILE ingestion is running, THE Index_Worker SHALL report progress as a raw fraction between 0 and 1 equal to processed_pages divided by total_pages across all files being ingested, and THE Insert_Disc_UI SHALL convert that fraction to a percentage for display.
3. WHEN ingestion completes, THE Insert_Disc_UI SHALL display 100% and indicate that the Disc is ready.
4. WHEN the student cancels ingestion, THE Index_Worker SHALL stop before processing the next page and THE Disc_Store SHALL discard the Chunks and index from the cancelled run.
5. WHEN the student cancels ingestion, THE Disc_Store SHALL keep the Disc and the content ingested before that run unchanged.

### Requirement 7: Persist Discs

**User Story:** As a student, I want my discs to survive reloads, so that I do not have to re-add notes.

#### Acceptance Criteria

1. WHEN ingestion completes, THE Disc_Store SHALL persist the Disc, its Chunks and its BM25 index in IndexedDB in a single transaction.
2. WHEN the application is reloaded, THE Disc_Store SHALL load the persisted Discs, Chunks and indexes without network access.
3. IF persisting to IndexedDB fails, THEN THE Disc_Store SHALL leave previously persisted data unchanged and THE Insert_Disc_UI SHALL display an error message.

### Requirement 8: Handle Bad Files

**User Story:** As a student, I want clear errors for bad files, so that one bad file does not break my disc.

#### Acceptance Criteria

1. IF a file is corrupt and the Parser cannot read the file, THEN THE Insert_Disc_UI SHALL display an error message naming the file and THE Ingest_Service SHALL continue with the remaining files.
2. IF a file contains no extractable text, THEN THE Insert_Disc_UI SHALL display an error message naming the file and THE Ingest_Service SHALL add no Chunks from that file.
3. IF a file fails to ingest, THEN THE Disc_Store SHALL leave the existing Chunks and index of the Disc unchanged by that file.
4. THE Insert_Disc_UI SHALL display error messages in plain language without stack traces.
