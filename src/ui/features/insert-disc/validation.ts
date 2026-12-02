import { DISC_SIZE_LIMIT } from '../../../core/disc';

/** Extensions accepted by Insert Disc (lowercase, with leading dot). */
export const SUPPORTED_EXTENSIONS = ['.pdf', '.md', '.txt'] as const;

/** Minimal file shape needed for validation (satisfied by `File`). */
export interface FileLike {
  name: string;
  size: number;
}

export interface FileValidationResult<T extends FileLike = FileLike> {
  accepted: T[];
  /** Plain-language messages, one per rejected file. */
  errors: string[];
}

export interface SizeCheckResult {
  ok: boolean;
  /** Plain-language message; present only when `ok` is false. */
  error?: string;
}

/** Returns the lowercase extension including the dot, or '' if there is none. */
function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot).toLowerCase();
}

/** True when the file name ends in .pdf, .md or .txt (case-insensitive). */
export function isSupportedFile(fileName: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(extensionOf(fileName));
}

/** Formats a byte count as a human-readable string, e.g. "12.5 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Message shown when a file has an unsupported extension. */
export function unsupportedFileMessage(fileName: string): string {
  return `"${fileName}" can't be added. Supported formats are: ${SUPPORTED_EXTENSIONS.join(', ')}.`;
}

/** Splits files into supported ones and one error message per unsupported file. */
export function validateFileTypes<T extends FileLike>(files: readonly T[]): FileValidationResult<T> {
  const accepted: T[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (isSupportedFile(file.name)) accepted.push(file);
    else errors.push(unsupportedFileMessage(file.name));
  }
  return { accepted, errors };
}

/**
 * Checks that existing disc size plus the new files stays within the limit
 * (a total exactly equal to the limit is allowed).
 */
export function validateTotalSize(
  existingSize: number,
  newFiles: readonly FileLike[],
  limit: number = DISC_SIZE_LIMIT,
): SizeCheckResult {
  const total = newFiles.reduce((sum, f) => sum + f.size, existingSize);
  if (total <= limit) return { ok: true };
  return {
    ok: false,
    error:
      `These files can't be added because the disc would be ${formatBytes(total)}. ` +
      `The disc currently holds ${formatBytes(existingSize)} and the limit is ${formatBytes(limit)}.`,
  };
}
