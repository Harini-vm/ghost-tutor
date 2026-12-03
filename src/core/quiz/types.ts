import type { Citation } from "../retrieve";

/** One answer option of a Question, already normalised (trimmed; lower case except acronyms). */
export type Choice = string;

export interface Question {
  prompt: string;
  /** Always length 4, pairwise distinct. */
  choices: Choice[];
  /** Index of the Answer_Key: choices[correctIndex]. */
  correctIndex: number;
  sourceSentence: string;
  citation: Citation;
  /** Heading of the Section the Source_Sentence is in; undefined when the Section has none. Shown as "From: …". */
  section?: string;
}

/** The Answer_Key of a Question (choices[correctIndex]). */
export function answerKey(q: Question): Choice {
  const key = q.choices[q.correctIndex];
  if (key === undefined) throw new RangeError(`correctIndex ${q.correctIndex} is out of range`);
  return key;
}

export type QuizMode = "whisper" | "ghost";

/** Number of Questions in one Quiz_Session. */
export const QUIZ_SIZE = 5;

export interface GeneratorResult {
  questions: Question[];
  /** The mode that actually produced the session: 'ghost' only if at least one ghost Question was accepted. */
  mode: QuizMode;
}
