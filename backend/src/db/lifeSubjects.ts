/**
 * Whose life a place was part of, among the subjects a place holds
 * (`experience_subjects`): the rule every read of the lives asks, so that who
 * stands over a list's rows, whose names a place is called by and whose
 * portrait is kept are the same people.
 */

/**
 * Whether the row `subject` of `experience_subjects` names a person whose life
 * the place was part of: what they did there was read, if only to say that the
 * inscription tells none of it (`{}`). A monument's subject has no acts:
 * Abraham Lincoln at the Lincoln Memorial.
 */
export const namesALifeSql = (subject: string): string => `${subject}.line = 'commemorates' AND ${subject}.acts IS NOT NULL`;
