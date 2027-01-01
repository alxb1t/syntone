import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

import { Status } from './Status';

const QuestionContext = createContext<((question: string | null) => void) | undefined>(undefined);

/**
 * Reads out the question of a press that takes two steps. One status does it for all, as at most one question is open
 * and a list may have hundreds of such buttons. No such button is in a dialog, out of which this would not be heard.
 */
export function QuestionProvider({ children }: { children: ReactNode }) {
  const [question, ask] = useState<string | null>(null);
  return (
    <QuestionContext value={ask}>
      <Status unseen>{question}</Status>
      {children}
    </QuestionContext>
  );
}

/** Has the question read out as it comes. Null while nothing is asked, so that the same one is heard again. */
export function useQuestion(question: string | null) {
  const ask = useContext(QuestionContext);
  if (!ask) throw new Error('There is no QuestionProvider above');
  useEffect(() => {
    if (question === null) return;
    ask(question);
    return () => {
      ask(null);
    };
  }, [ask, question]);
}
