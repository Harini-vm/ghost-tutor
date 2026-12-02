/** Maximum total size of a Disc's files, in bytes (50 MiB). */
export const DISC_SIZE_LIMIT = 52_428_800;

export interface Disc {
  id: string;
  name: string;
  subject: string;
  files: { name: string; size: number }[];
  /** Bytes, sum of files[].size. */
  totalSize: number;
  /** Epoch ms. */
  createdAt: number;
}
