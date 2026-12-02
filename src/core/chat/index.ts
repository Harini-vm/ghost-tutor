import { getDb } from '../db';

export interface Citation {
  fileName: string;
  pageNumber: number;
}

export interface ChatTurn {
  id: string;
  discId: string;
  question: string;
  answer: string;
  citations: Citation[];
  /** Epoch ms, also the ordering key. */
  createdAt: number;
}

/** Appends one turn to a Disc's chat history. */
export async function saveTurn(turn: ChatTurn): Promise<void> {
  const db = await getDb();
  await db.put('chatHistory', turn);
}

/** Returns a Disc's chat history in original (createdAt) order. */
export async function loadHistory(discId: string): Promise<ChatTurn[]> {
  const db = await getDb();
  const turns = await db.getAllFromIndex('chatHistory', 'discId', discId);
  return turns.sort((a, b) => a.createdAt - b.createdAt);
}
