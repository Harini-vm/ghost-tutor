import { createElement } from 'react';
import type { ReactElement } from 'react';
import { safeLazy } from '../../three/safe-lazy';
import type { QuizScreenProps } from './QuizScreen';

export type { QuizScreenProps } from './QuizScreen';

function QuizLoadFallback(): ReactElement {
  return createElement(
    'p',
    { role: 'status' },
    "The quiz couldn't load. Close and reopen this disc to try again.",
  );
}

export const QuizScreenLazy = safeLazy<QuizScreenProps>(() => import('./QuizScreen'), QuizLoadFallback);
