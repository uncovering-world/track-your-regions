/**
 * An answer that names the place itself, with the title of its English article
 * (#3476), and settles the question that asked for a name: two requests, as an
 * edit and an answer are.
 *
 * The name goes first: settled alone, the question would leave the queue with
 * no name chosen. Where the second is refused the name is public already, so
 * that is said in the notice line and the place is read again, and why the
 * question still stands is said on the card.
 */

import { useQueryClient } from '@tanstack/react-query';
import { editExperience } from '../../api/curation';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { namedSaid } from './selection/answerWords';

export function useNamedAnswer(experienceId: number, onDone: (message?: string) => void) {
  const queryClient = useQueryClient();
  return async <T,>(name: string, settle: () => Promise<T>): Promise<T> => {
    await editExperience(experienceId, { name });
    try {
      return await settle();
    } catch (failure) {
      onDone(namedSaid(name));
      invalidateExperiences(queryClient, { experienceId });
      throw failure;
    }
  };
}
